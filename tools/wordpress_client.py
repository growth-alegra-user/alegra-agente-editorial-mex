#!/usr/bin/env python3
"""Cliente seguro y deliberadamente limitado para WordPress México."""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
from pathlib import Path
from typing import Any, Mapping

import requests


DEFAULT_BASE_URL = "https://blog.alegra.com/mexico"
TIMEOUT_SECONDS = 30
USER_AGENT = "CodexCloud-IE-Mexico/1.0"
AUTH_ENV_VAR = "WP_AUTH_HEADER"
INVENTORY_STATUSES = ("publish", "draft", "pending", "future")
INVENTORY_FIELDS = (
    "id", "status", "type", "slug", "title", "link", "date", "date_gmt",
    "modified", "modified_gmt", "categories", "tags", "featured_media", "excerpt",
)


class WordPressClientError(RuntimeError):
    """Error seguro para mostrar al operador, sin datos de autenticación."""


class AuthenticationRequiredError(WordPressClientError):
    """La autenticación requerida no está configurada."""


class PublishingDisabledError(WordPressClientError):
    """La publicación está bloqueada por diseño."""


class DraftRequiredError(WordPressClientError):
    """La entrada no está en borrador y no puede modificarse."""


class WordPressClient:
    """Acceso mínimo a la API REST de WordPress con publicación bloqueada."""

    def __init__(
        self,
        base_url: str = DEFAULT_BASE_URL,
        *,
        dry_run: bool = False,
        session: requests.Session | None = None,
    ) -> None:
        auth_header = os.environ.get(AUTH_ENV_VAR)
        if not auth_header:
            raise AuthenticationRequiredError(
                f"Falta la variable de entorno {AUTH_ENV_VAR}."
            )
        self.base_url = base_url.rstrip("/")
        self.dry_run = dry_run
        self._auth_header = auth_header
        self._session = session or requests.Session()

    @property
    def _api_url(self) -> str:
        return f"{self.base_url}/wp-json/wp/v2"

    def _headers(self, **extra: str) -> dict[str, str]:
        return {
            "Authorization": self._auth_header,
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            **extra,
        }

    def _request(self, method: str, path: str, *, collection: bool = False, **kwargs: Any) -> Any:
        try:
            response = self._session.request(
                method,
                f"{self._api_url}/{path.lstrip('/')}",
                headers=kwargs.pop("headers", self._headers()),
                timeout=TIMEOUT_SECONDS,
                allow_redirects=False,
                **kwargs,
            )
        except requests.RequestException as exc:
            # No se propaga el mensaje de requests: puede contener cabeceras o URL sensibles.
            raise WordPressClientError("No fue posible conectar con WordPress.") from None

        if 300 <= response.status_code < 400:
            raise WordPressClientError("Redirección de WordPress rechazada por seguridad.")

        if response.status_code >= 400:
            messages = {
                400: "Solicitud inválida (400).",
                401: "Autenticación rechazada (401).",
                403: "Acceso no autorizado (403).",
                404: "Recurso no encontrado (404).",
                429: "Límite de solicitudes excedido (429). Intenta más tarde.",
                500: "WordPress presentó un error interno (500).",
            }
            message = messages.get(
                response.status_code,
                f"WordPress respondió con el código HTTP {response.status_code}.",
            )
            raise WordPressClientError(message)

        try:
            data = response.json()
        except (ValueError, requests.JSONDecodeError) as exc:
            raise WordPressClientError("WordPress devolvió una respuesta no válida.") from exc
        if collection:
            if not isinstance(data, list) or any(not isinstance(row, dict) for row in data):
                raise WordPressClientError("Colección WordPress no válida.")
            try:
                total = int(response.headers["X-WP-Total"])
                pages = int(response.headers["X-WP-TotalPages"])
                if total < 0 or pages < 0:
                    raise ValueError
            except (KeyError, ValueError, TypeError):
                raise WordPressClientError("Faltan totales de paginación verificables.") from None
            return {"posts": data, "total": total, "pages": pages, "http_status": response.status_code}
        if not isinstance(data, dict):
            raise WordPressClientError("WordPress devolvió un formato inesperado.")
        return data

    def whoami(self) -> dict[str, Any]:
        """Devuelve únicamente datos no sensibles del usuario autenticado."""
        data = self._request("GET", "users/me", params={"context": "edit"})
        return {key: data.get(key) for key in ("id", "name", "slug", "roles") if key in data}

    def get_post(self, post_id: int) -> dict[str, Any]:
        return self._request("GET", f"posts/{post_id}", params={"context": "edit"})

    def get_media(self, media_id: int) -> dict[str, Any]:
        return self._request("GET", f"media/{media_id}", params={"context": "edit"})

    def list_posts(self, status: str, *, per_page: int = 100, max_pages: int = 1000) -> dict[str, Any]:
        """Inventario completo por estado; proyección sin content ni meta privados."""
        if status not in INVENTORY_STATUSES or type(per_page) is not int or not 1 <= per_page <= 100:
            raise WordPressClientError("Estado o tamaño de página de inventario inválido.")
        if type(max_pages) is not int or max_pages < 1:
            raise WordPressClientError("Límite de páginas inválido.")
        rows, queries, seen = [], [], set()
        expected = None
        for page in range(1, max_pages + 1):
            data = self._request("GET", "posts", collection=True, params={
                "context": "edit", "status": status, "page": page, "per_page": per_page,
                "orderby": "id", "order": "asc", "_fields": ",".join(INVENTORY_FIELDS),
            })
            totals = (data["total"], data["pages"])
            if expected is None:
                expected = totals
                if data["pages"] != (data["total"] + per_page - 1) // per_page or data["pages"] > max_pages:
                    raise WordPressClientError("Inventario excede límites o paginación inconsistente.")
            elif totals != expected:
                raise WordPressClientError("El inventario cambió durante la lectura; repetir snapshot.")
            queries.append({"endpoint": f"{self._api_url}/posts", "status": status,
                            "page": page, "http_status": data["http_status"]})
            for row in data["posts"]:
                post_id = row.get("id")
                if (type(post_id) is not int or post_id <= 0 or post_id in seen
                        or row.get("status") != status or "content" in row):
                    raise WordPressClientError("Fila duplicada, estado incorrecto o proyección inesperada.")
                seen.add(post_id)
                rows.append({key: row[key] for key in INVENTORY_FIELDS if key in row})
            if page >= data["pages"]:
                if len(rows) != data["total"]:
                    raise WordPressClientError("Inventario incompleto según total WordPress.")
                return {"posts": rows, "total": data["total"], "queries": queries}
        raise WordPressClientError("Inventario incompleto por límite de paginación.")

    def inventory(self, *, per_page: int = 100, max_pages: int = 1000) -> list[dict[str, Any]]:
        """Compatibilidad analítica: inventario completo usando el lector estricto por estado."""
        posts: list[dict[str, Any]] = []
        seen: set[int] = set()
        for status in INVENTORY_STATUSES:
            collection = self.list_posts(status, per_page=per_page, max_pages=max_pages)
            for row in collection["posts"]:
                post_id = row["id"]
                if post_id in seen:
                    raise WordPressClientError("Post presente en múltiples estados; repetir inventario.")
                seen.add(post_id)
                posts.append(row)
        return posts

    def create_draft(self, fields: Mapping[str, Any]) -> dict[str, Any]:
        payload = dict(fields)
        payload["status"] = "draft"
        if self.dry_run:
            return {"dry_run": True, "operation": "create-draft", "payload": payload}
        return self._request("POST", "posts", json=payload)

    def update_draft(self, post_id: int, fields: Mapping[str, Any]) -> dict[str, Any]:
        current = self.get_post(post_id)
        if current.get("status") != "draft":
            raise DraftRequiredError("Solo se pueden actualizar entradas en estado draft.")
        payload = dict(fields)
        payload["status"] = "draft"
        if self.dry_run:
            return {
                "dry_run": True,
                "operation": "update-draft",
                "post_id": post_id,
                "payload": payload,
            }
        return self._request("POST", f"posts/{post_id}", json=payload)

    def upload_media(self, image_path: Path) -> dict[str, Any]:
        path = Path(image_path)
        if not path.is_file():
            raise WordPressClientError(f"No existe la imagen: {path}")
        content_type = mimetypes.guess_type(path.name)[0]
        if not content_type or not content_type.startswith("image/"):
            raise WordPressClientError("upload-media acepta únicamente imágenes.")
        if self.dry_run:
            return {
                "dry_run": True,
                "operation": "upload-media",
                "filename": path.name,
                "content_type": content_type,
            }
        headers = self._headers(
            **{
                "Content-Type": content_type,
                "Content-Disposition": f'attachment; filename="{path.name}"',
            }
        )
        data = self._request("POST", "media", headers=headers, data=path.read_bytes())
        return {"id": data.get("id"), "url": data.get("source_url")}

    def publish(self, post_id: int) -> None:
        del post_id
        raise PublishingDisabledError("La publicación permanece deshabilitada.")


class WordPressInventoryClient(WordPressClient):
    """Transporte para inventario: solo GET de posts; bloquea todas las mutaciones."""

    def _request(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        if method != "GET" or path != "posts":
            raise WordPressClientError("Inventario permite únicamente GET de la colección posts.")
        return super()._request(method, path, **kwargs)


def _json_object(raw: str) -> dict[str, Any]:
    try:
        value = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise argparse.ArgumentTypeError("FIELDS debe ser JSON válido.") from exc
    if not isinstance(value, dict):
        raise argparse.ArgumentTypeError("FIELDS debe ser un objeto JSON.")
    return value


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--dry-run", action="store_true", help="No ejecutar escrituras")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("whoami")
    get_post = commands.add_parser("get-post")
    get_post.add_argument("post_id", type=int)
    create = commands.add_parser("create-draft")
    create.add_argument("fields", type=_json_object, metavar="FIELDS")
    update = commands.add_parser("update-draft")
    update.add_argument("post_id", type=int)
    update.add_argument("fields", type=_json_object, metavar="FIELDS")
    upload = commands.add_parser("upload-media")
    upload.add_argument("image", type=Path)
    publish = commands.add_parser("publish")
    publish.add_argument("post_id", type=int)
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        client = WordPressClient(args.base_url, dry_run=args.dry_run)
        if args.command == "whoami":
            result = client.whoami()
        elif args.command == "get-post":
            result = client.get_post(args.post_id)
        elif args.command == "create-draft":
            result = client.create_draft(args.fields)
        elif args.command == "update-draft":
            result = client.update_draft(args.post_id, args.fields)
        elif args.command == "upload-media":
            result = client.upload_media(args.image)
        else:
            result = client.publish(args.post_id)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except WordPressClientError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
