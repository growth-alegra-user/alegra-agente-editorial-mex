"""Avisos operativos de Google Chat, desacoplados de las escrituras editoriales."""

from __future__ import annotations

from dataclasses import dataclass
from hashlib import sha256
import html
import json
import os
from pathlib import Path
import re
import time
from typing import Any
from urllib.parse import urlsplit

import requests


WEBHOOK_ENV = "GCHAT_WEBHOOK_URL"
ALLOWED_HOST = "chat.googleapis.com"
FINAL_DRAFT_STATE = "DRAFT_SAVED_PREVIEW_REQUIRED"


class NotificationError(RuntimeError):
    """Error seguro: sus mensajes nunca incluyen datos del webhook o respuestas."""


@dataclass(frozen=True)
class NotificationResult:
    sent: bool
    duplicate: bool = False
    category: str = "ok"


def _text(value: Any, limit: int = 500) -> str:
    """Neutraliza el marcado de Chat y acota contenido no confiable."""
    clean = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", " ", str(value or ""))
    clean = re.sub(r"\s+", " ", clean).strip()
    return html.escape(clean[:limit], quote=True)


def _safe_url(value: Any, *, edit_link: bool = False) -> str:
    raw = str(value or "").strip()
    try:
        parsed = urlsplit(raw)
        port = parsed.port
    except ValueError as exc:
        raise NotificationError("URL operativa inválida.") from exc
    allowed = {"blog.alegra.com"} if edit_link else {
        "blog.alegra.com", "www.sat.gob.mx", "sat.gob.mx", "www.gob.mx", "gob.mx",
        "www.dof.gob.mx", "dof.gob.mx", "www.inegi.org.mx", "inegi.org.mx",
        "www.banxico.org.mx", "banxico.org.mx", "www.imss.gob.mx", "imss.gob.mx",
        "www.infonavit.org.mx", "infonavit.org.mx", "www.prodecon.gob.mx", "prodecon.gob.mx",
    }
    if (parsed.scheme != "https" or parsed.hostname not in allowed or parsed.username or parsed.password
            or parsed.fragment or port not in (None, 443)):
        raise NotificationError("URL operativa inválida.")
    if edit_link and not (parsed.path == "/mexico/wp-admin/post.php" and
                          re.fullmatch(r"post=\d+&action=edit", parsed.query)):
        raise NotificationError("Enlace de edición inválido.")
    return html.escape(raw, quote=True)


def _items(values: Any, *, urls: bool = False, maximum: int = 8) -> str:
    if not isinstance(values, list):
        return "ninguno"
    rendered = []
    for value in values[:maximum]:
        if urls:
            if isinstance(value, dict):
                label, value = value.get("title") or value.get("institution") or "Fuente", value.get("url")
            else:
                label = "Fuente"
            rendered.append(f"{_text(label, 100)} — {_safe_url(value)}")
        elif isinstance(value, dict):
            rendered.append(_text(value.get("reason") or value.get("kind") or json.dumps(value, ensure_ascii=False), 220))
        else:
            rendered.append(_text(value, 220))
    return "; ".join(rendered) or "ninguno"


def render_message(report: dict[str, Any]) -> str:
    """Renderiza uno de los tres contratos de aviso a texto seguro de Chat."""
    kind = report.get("notification_type")
    prefix = "PRUEBA — " if report.get("test") is True else ""
    if kind == "ready":
        rank = report.get("rank_math_score")
        rank = rank if type(rank) is int and 0 <= rank <= 100 else "pendiente"
        required = ("title", "action", "post_id", "edit_url", "slug", "editorial_score")
        if any(report.get(key) in (None, "") for key in required):
            raise NotificationError("Reporte de borrador listo incompleto.")
        return "\n".join([
            f"🟢 {prefix}BORRADOR LISTO", f"Título: {_text(report['title'])}",
            f"Acción: {_text(report['action'])}", f"ID: {_text(report['post_id'], 20)}",
            f"Edición: {_safe_url(report['edit_url'], edit_link=True)}", f"Slug: {_text(report['slug'], 200)}",
            f"Puntuación editorial: {_text(report['editorial_score'], 30)}",
            f"Rank Math real: {_text(rank, 30)}", f"Recursos: {_items(report.get('resources'))}",
            f"Señales principales: {_items(report.get('signals'), maximum=3)}",
            f"Fuentes primarias: {_items(report.get('primary_sources'), urls=True)}",
            f"Alternativas descartadas: {_items(report.get('discarded_alternatives'))}",
            "Publicación: bloqueada",
        ])
    if kind == "review":
        return "\n".join([
            f"🟡 {prefix}REVISIÓN NECESARIA", f"Borrador creado: {_text(report.get('post_id'), 20)}",
            f"Validaciones pendientes: {_items(report.get('pending_validations'))}",
            f"Revisión humana: {_items(report.get('human_review'))}",
            f"Edición: {_safe_url(report.get('edit_url'), edit_link=True)}", "Publicación: bloqueada",
        ])
    if kind == "blocked":
        return "\n".join([
            f"🔴 {prefix}EJECUCIÓN BLOQUEADA", f"Etapa: {_text(report.get('stage'), 120)}",
            f"Categoría segura: {_text(report.get('error_category'), 120)}",
            f"Acción humana: {_text(report.get('human_action'), 300)}", "Publicación: bloqueada",
        ])
    raise NotificationError("Tipo de notificación inválido.")


def _webhook() -> str:
    value = os.environ.get(WEBHOOK_ENV, "")
    try:
        parsed = urlsplit(value)
        port = parsed.port
    except ValueError as exc:
        raise NotificationError("Google Chat no está configurado de forma segura.") from exc
    if (parsed.scheme != "https" or parsed.hostname != ALLOWED_HOST or parsed.username or parsed.password
            or parsed.fragment or port not in (None, 443) or not parsed.path.startswith("/v1/spaces/")):
        raise NotificationError("Google Chat no está configurado de forma segura.")
    return value


class GoogleChatNotifier:
    def __init__(self, *, session=None, attempts: int = 3, timeout: tuple[float, float] = (3.05, 8.0), sleeper=time.sleep):
        self.session = session or requests.Session()
        self.attempts = max(1, min(int(attempts), 3))
        self.timeout = timeout
        self.sleeper = sleeper

    def send(self, report: dict[str, Any], receipt_dir: Path) -> NotificationResult:
        run_id, post_id = str(report.get("run_id") or ""), str(report.get("post_id") or "none")
        if not re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", run_id):
            raise NotificationError("run_id inválido.")
        receipt_dir = Path(receipt_dir)
        receipt_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        key = sha256(f"{run_id}:{post_id}".encode()).hexdigest()
        receipt = receipt_dir / f"{key}.sent"
        pending = receipt_dir / f"{key}.pending"
        if receipt.exists():
            return NotificationResult(False, duplicate=True, category="duplicate")
        try:
            descriptor = os.open(pending, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(descriptor)
        except FileExistsError:
            return NotificationResult(False, duplicate=True, category="duplicate")
        try:
            payload = {"text": render_message(report)}
            webhook = _webhook()  # Se mantiene solo en memoria; nunca se registra ni persiste.
            for attempt in range(self.attempts):
                try:
                    response = self.session.post(webhook, json=payload, timeout=self.timeout, allow_redirects=False)
                    if 200 <= response.status_code < 300:
                        pending.replace(receipt)
                        return NotificationResult(True)
                    retryable = response.status_code == 429 or 500 <= response.status_code < 600
                except requests.RequestException:
                    retryable = True
                if not retryable or attempt + 1 == self.attempts:
                    break
                self.sleeper(0.25 * (2 ** attempt))
            return NotificationResult(False, category="delivery_failed")
        finally:
            pending.unlink(missing_ok=True)


def pipeline_notification(report: dict[str, Any], manifest: dict[str, Any], run_id: str) -> dict[str, Any]:
    """Adapta el reporte existente sin intervenir en el resultado editorial."""
    post_id = report.get("post_id")
    edit_url = (f"https://blog.alegra.com/mexico/wp-admin/post.php?post={post_id}&action=edit"
                if type(post_id) is int and post_id > 0 else None)
    failed = [v.get("name") for v in report.get("validations", [])
              if v.get("critical", True) and not v.get("passed")]
    if report.get("state") == FINAL_DRAFT_STATE and not failed:
        critical = [v for v in report.get("validations", []) if v.get("critical", True)]
        validated_score = (f"{round(100 * sum(bool(v.get('passed')) for v in critical) / len(critical))}/100"
                           if critical else "pendiente")
        operation = {"create": "crear draft", "optimize": "actualizar draft",
                     "update": "actualizar draft"}.get(report.get("selection", {}).get("action"), "revisar draft")
        return {"notification_type": "ready", "run_id": run_id, "post_id": post_id,
                "title": manifest.get("title"), "action": operation,
                "edit_url": edit_url, "slug": urlsplit(manifest.get("url", "")).path.rstrip("/").split("/")[-1],
                "editorial_score": manifest.get("editorial", {}).get("score", validated_score),
                "rank_math_score": report.get("rank_math_score"),
                "resources": [v.get("media_id") for v in manifest.get("visuals", {}).values()] +
                             [manifest.get("value_asset", {}).get("name")],
                "signals": [report.get("selection", {}).get("reason"), "validaciones críticas aprobadas",
                            "persistencia del draft verificada"],
                "primary_sources": manifest.get("sources", []), "discarded_alternatives": report.get("discarded_alternatives", [])}
    if post_id and report.get("state") != "WRITE_OUTCOME_UNKNOWN":
        return {"notification_type": "review", "run_id": run_id, "post_id": post_id, "edit_url": edit_url,
                "pending_validations": failed or ["vista previa humana"],
                "human_review": ["revisar contenido, recursos y Rank Math antes de cualquier publicación"]}
    categories = {"WRITE_OUTCOME_UNKNOWN": "resultado_de_escritura_desconocido",
                  "STOPPED_BEFORE_WRITE": "validacion_o_configuracion", "FAIL_REGRESSION": "regresion_postflight"}
    return {"notification_type": "blocked", "run_id": run_id, "post_id": post_id,
            "stage": report.get("state", "etapa_desconocida"),
            "error_category": categories.get(report.get("state"), "ejecucion_bloqueada"),
            "human_action": "revisar el reporte local seguro y reconciliar el ID antes de reintentar"}
