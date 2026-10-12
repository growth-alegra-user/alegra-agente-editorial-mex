"""Fuentes Google de solo lectura para el monitoreo editorial de IE México."""

from __future__ import annotations

import copy
import base64
import json
import os
import time
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Callable, Iterable, Mapping
from urllib.parse import quote

import requests
from google.auth.transport.requests import Request
from google.oauth2.service_account import Credentials


GSC_SITE_URL = "https://blog.alegra.com/"
MEXICO_URL_PREFIX = "https://blog.alegra.com/mexico/"
MEXICO_PATH_PREFIX = "/mexico/"
GOOGLE_CREDENTIALS_ENV = "GOOGLE_SERVICE_ACCOUNT_JSON"
READ_ONLY_SCOPES = (
    "https://www.googleapis.com/auth/webmasters.readonly",
    "https://www.googleapis.com/auth/analytics.readonly",
)


class GoogleSourceError(RuntimeError):
    """Error deliberadamente depurado: nunca contiene cuerpos ni credenciales."""


class GoogleConfigurationError(GoogleSourceError):
    pass


class GoogleAPIError(GoogleSourceError):
    pass


def closed_date_range(days: int = 90, *, today: date | None = None) -> tuple[str, str]:
    """Rango cerrado en hoy - 2 días para evitar datos preliminares."""
    if days < 1:
        raise ValueError("days debe ser positivo")
    end = (today or date.today()) - timedelta(days=2)
    return (end - timedelta(days=days - 1)).isoformat(), end.isoformat()


def credentials_from_environment() -> Credentials:
    raw = os.environ.get(GOOGLE_CREDENTIALS_ENV)
    if not raw:
        raise GoogleConfigurationError(f"Falta la variable {GOOGLE_CREDENTIALS_ENV}.")
    try:
        try:
            info = json.loads(raw)
        except json.JSONDecodeError:
            info = json.loads(base64.b64decode(raw, validate=True).decode("utf-8"))
        if isinstance(info, str):
            info = json.loads(info)
        if not isinstance(info, dict):
            raise ValueError
        return Credentials.from_service_account_info(info, scopes=READ_ONLY_SCOPES)
    except (ValueError, TypeError, KeyError, UnicodeDecodeError, json.JSONDecodeError):
        raise GoogleConfigurationError(
            f"{GOOGLE_CREDENTIALS_ENV} no contiene una cuenta de servicio válida."
        ) from None


class GoogleReadOnlyTransport:
    """GET/POST de consulta con caché acotada y reintentos de cuota/transitorios."""

    def __init__(
        self,
        credentials: Credentials,
        *,
        session: requests.Session | None = None,
        retries: int = 4,
        cache_ttl: int = 300,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.credentials = credentials
        self.session = session or requests.Session()
        self.retries = retries
        self.cache_ttl = cache_ttl
        self.sleep = sleep
        self._cache: dict[str, tuple[float, dict[str, Any]]] = {}

    def request(
        self,
        method: str,
        url: str,
        *,
        params: Mapping[str, Any] | None = None,
        json_body: Mapping[str, Any] | None = None,
        cache: bool = True,
    ) -> dict[str, Any]:
        method = method.upper()
        if method not in {"GET", "POST"}:
            raise GoogleAPIError("Operación Google no permitida.")
        key = json.dumps([method, url, params or {}, json_body or {}], sort_keys=True)
        cached = self._cache.get(key)
        if cache and cached and time.monotonic() - cached[0] < self.cache_ttl:
            return copy.deepcopy(cached[1])

        if not self.credentials.valid:
            try:
                self.credentials.refresh(Request(session=self.session))
            except Exception:
                raise GoogleAPIError("No fue posible autenticar la cuenta de servicio.") from None
        headers = {"Authorization": f"Bearer {self.credentials.token}", "Accept": "application/json"}
        for attempt in range(self.retries + 1):
            try:
                response = self.session.request(
                    method, url, params=params, json=json_body, headers=headers, timeout=30
                )
            except requests.RequestException:
                if attempt == self.retries:
                    raise GoogleAPIError("No fue posible conectar con la API de Google.") from None
                self.sleep(min(2**attempt, 16))
                continue
            if response.status_code in {429, 500, 502, 503, 504} and attempt < self.retries:
                retry_after = response.headers.get("Retry-After", "")
                delay = float(retry_after) if retry_after.isdigit() else min(2**attempt, 16)
                self.sleep(delay)
                continue
            if response.status_code >= 400:
                raise GoogleAPIError(f"La API de Google respondió HTTP {response.status_code}.")
            try:
                payload = response.json()
            except ValueError:
                raise GoogleAPIError("La API de Google devolvió una respuesta no válida.") from None
            if not isinstance(payload, dict):
                raise GoogleAPIError("La API de Google devolvió un formato inesperado.")
            if cache:
                self._cache[key] = (time.monotonic(), copy.deepcopy(payload))
            return payload
        raise GoogleAPIError("Se agotaron los reintentos de Google.")


@dataclass(frozen=True)
class VerifiedProperty:
    resource_name: str
    display_name: str


class SearchConsoleSource:
    def __init__(self, transport: GoogleReadOnlyTransport) -> None:
        self.transport = transport

    def verify_property(self) -> VerifiedProperty:
        payload = self.transport.request("GET", "https://www.googleapis.com/webmasters/v3/sites")
        for entry in payload.get("siteEntry", []):
            if entry.get("siteUrl") == GSC_SITE_URL and entry.get("permissionLevel") not in {None, "siteUnverifiedUser"}:
                return VerifiedProperty(GSC_SITE_URL, GSC_SITE_URL)
        raise GoogleAPIError(f"La cuenta no tiene acceso verificado a {GSC_SITE_URL}.")

    def rows(self, start_date: str, end_date: str, *, row_limit: int = 25_000) -> list[dict[str, Any]]:
        self.verify_property()
        endpoint = (
            "https://www.googleapis.com/webmasters/v3/sites/"
            f"{quote(GSC_SITE_URL, safe='')}/searchAnalytics/query"
        )
        all_rows: list[dict[str, Any]] = []
        start_row = 0
        while True:
            body = {
                "startDate": start_date,
                "endDate": end_date,
                "dimensions": ["page", "query", "country", "device"],
                "dataState": "final",
                "rowLimit": row_limit,
                "startRow": start_row,
                "dimensionFilterGroups": [{"filters": [{
                    "dimension": "page", "operator": "contains", "expression": MEXICO_URL_PREFIX
                }]}],
            }
            batch = self.transport.request("POST", endpoint, json_body=body).get("rows", [])
            if not isinstance(batch, list):
                raise GoogleAPIError("GSC devolvió filas con formato inesperado.")
            filtered = [r for r in batch if str((r.get("keys") or [""])[0]).startswith(MEXICO_URL_PREFIX)]
            all_rows.extend(filtered)
            if len(batch) < row_limit:
                break
            start_row += row_limit
        return all_rows


class GA4Source:
    ADMIN_ROOT = "https://analyticsadmin.googleapis.com/v1beta"
    DATA_ROOT = "https://analyticsdata.googleapis.com/v1beta"

    def __init__(self, transport: GoogleReadOnlyTransport) -> None:
        self.transport = transport

    def accessible_properties(self) -> list[VerifiedProperty]:
        results: list[VerifiedProperty] = []
        token: str | None = None
        while True:
            params = {"pageSize": 200}
            if token:
                params["pageToken"] = token
            payload = self.transport.request("GET", f"{self.ADMIN_ROOT}/accountSummaries", params=params)
            for account in payload.get("accountSummaries", []):
                for prop in account.get("propertySummaries", []):
                    name = prop.get("property")
                    if name:
                        results.append(VerifiedProperty(name, prop.get("displayName", name)))
            token = payload.get("nextPageToken")
            if not token:
                return results

    def _run_report(self, property_name: str, body: Mapping[str, Any]) -> dict[str, Any]:
        return self.transport.request(
            "POST", f"{self.DATA_ROOT}/{property_name}:runReport", json_body=body
        )

    def discover_mexico_property(self, start_date: str, end_date: str) -> VerifiedProperty:
        """Descubre por datos bajo /mexico/, sin asumir ni configurar un ID."""
        candidates: list[tuple[float, VerifiedProperty]] = []
        for prop in self.accessible_properties():
            body = {
                "dateRanges": [{"startDate": start_date, "endDate": end_date}],
                "dimensions": [{"name": "pagePath"}],
                "metrics": [{"name": "sessions"}],
                "dimensionFilter": {"filter": {"fieldName": "pagePath", "stringFilter": {
                    "matchType": "BEGINS_WITH", "value": MEXICO_PATH_PREFIX, "caseSensitive": False
                }}},
                "limit": "1",
            }
            try:
                payload = self._run_report(prop.resource_name, body)
            except GoogleAPIError:
                continue
            sessions = sum(float(v.get("value", 0)) for r in payload.get("rows", []) for v in r.get("metricValues", []))
            if sessions > 0 or payload.get("rowCount", 0) > 0:
                candidates.append((sessions, prop))
        if not candidates:
            raise GoogleAPIError("Ninguna propiedad GA4 accesible contiene datos para /mexico/.")
        candidates.sort(key=lambda item: (-item[0], item[1].resource_name))
        return candidates[0][1]

    def available_metrics(self, prop: VerifiedProperty) -> set[str]:
        payload = self.transport.request("GET", f"{self.DATA_ROOT}/{prop.resource_name}/metadata")
        return {m.get("apiName") for m in payload.get("metrics", []) if m.get("apiName")}

    def rows(
        self, prop: VerifiedProperty, start_date: str, end_date: str, *, page_size: int = 100_000
    ) -> tuple[list[dict[str, Any]], list[str]]:
        available = self.available_metrics(prop)
        desired = ["sessions", "totalUsers", "screenPageViews", "engagedSessions", "engagementRate"]
        desired.extend(m for m in ("keyEvents", "conversions") if m in available)
        metrics = [m for m in desired if m in available]
        if not metrics:
            raise GoogleAPIError("GA4 no expone las métricas editoriales requeridas.")
        results: list[dict[str, Any]] = []
        offset = 0
        while True:
            body = {
                "dateRanges": [{"startDate": start_date, "endDate": end_date}],
                "dimensions": [{"name": "pagePathPlusQueryString"}],
                "metrics": [{"name": m} for m in metrics],
                "dimensionFilter": {"filter": {"fieldName": "pagePathPlusQueryString", "stringFilter": {
                    "matchType": "BEGINS_WITH", "value": MEXICO_PATH_PREFIX, "caseSensitive": False
                }}},
                "limit": str(page_size),
                "offset": str(offset),
            }
            payload = self._run_report(prop.resource_name, body)
            batch = payload.get("rows", [])
            if not isinstance(batch, list):
                raise GoogleAPIError("GA4 devolvió filas con formato inesperado.")
            results.extend(batch)
            offset += len(batch)
            if not batch or offset >= int(payload.get("rowCount", len(results))):
                return results, metrics


def build_sources() -> tuple[SearchConsoleSource, GA4Source]:
    transport = GoogleReadOnlyTransport(credentials_from_environment())
    return SearchConsoleSource(transport), GA4Source(transport)
