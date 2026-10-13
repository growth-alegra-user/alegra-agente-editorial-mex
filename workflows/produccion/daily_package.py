"""Paquete editorial diario IE México. Dry-run: no contiene transporte WordPress."""

from __future__ import annotations

from hashlib import sha256
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
from typing import Any, Callable
from urllib.parse import parse_qs, urlsplit

from workflows.produccion.editorial_contract import SKILLS, skill_context
from workflows.produccion.editorial_pipeline import safe_data
from workflows.radar.topic_selector import normalize


OFFICIAL_HOSTS = {"sat.gob.mx", "www.sat.gob.mx", "dof.gob.mx", "www.dof.gob.mx",
                  "diputados.gob.mx", "www.diputados.gob.mx", "gob.mx", "www.gob.mx",
                  "imss.gob.mx", "www.imss.gob.mx", "infonavit.org.mx", "www.infonavit.org.mx",
                  "prodecon.gob.mx", "www.prodecon.gob.mx", "inegi.org.mx", "www.inegi.org.mx",
                  "banxico.org.mx", "www.banxico.org.mx"}
YEAR_RE = re.compile(r"(?:19|20)\d{2}")


class PackageBlocked(RuntimeError):
    pass


class HtmlFacts(HTMLParser):
    def __init__(self, html: str):
        super().__init__()
        self.headings: list[tuple[str, str]] = []
        self.links: list[tuple[str, str]] = []
        self._heading: str | None = None
        self._link: str | None = None
        self._buffer: list[str] = []
        self.text: list[str] = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in {"h1", "h2", "h3", "h4"}:
            self._heading, self._buffer = tag, []
        if tag == "a":
            self._link, self._buffer = attrs.get("href", ""), []

    def handle_data(self, data):
        self.text.append(data)
        if self._heading or self._link:
            self._buffer.append(data)

    def handle_endtag(self, tag):
        value = " ".join(self._buffer).strip()
        if tag == self._heading:
            self.headings.append((tag, value)); self._heading = None; self._buffer = []
        elif tag == "a" and self._link is not None:
            self.links.append((self._link, value)); self._link = None; self._buffer = []


def _blocked(reasons: list[str], skill_hashes: dict[str, str] | None = None) -> dict[str, Any]:
    return {"version": 1, "state": "blocked", "mode": "dry-run", "reasons": reasons,
            "artifacts": {}, "score": 0, "skill_hashes": skill_hashes or {},
            "write_authorized": False, "publish_blocked": True, "images_generated": False}


def _apply_update(existing: dict[str, Any], draft: dict[str, Any]) -> str:
    content = existing.get("content")
    replacements = draft.get("replacements")
    if not isinstance(content, str) or not content or not isinstance(replacements, list) or not replacements:
        raise PackageBlocked("update requiere contenido existente y reemplazos explícitos")
    updated = content
    for item in replacements:
        before, after = item.get("before"), item.get("after")
        if not isinstance(before, str) or not before or not isinstance(after, str) or not after:
            raise PackageBlocked("reemplazo incompleto")
        if updated.count(before) != 1:
            raise PackageBlocked("cada fragmento before debe coincidir exactamente una vez")
        updated = updated.replace(before, after, 1)
    return updated


def _score(draft: dict[str, Any], html: str, facts: HtmlFacts, source_count: int) -> tuple[int, dict[str, int]]:
    text = " ".join(facts.text).casefold()
    word_count = len(re.findall(r"\b[\wáéíóúüñ]+\b", text, re.I))
    primary = draft.get("primary_keyword", "").casefold()
    components = {
        "completeness": 20 if all(draft.get(k) for k in ("title", "excerpt", "slug", "primary_keyword",
                                                           "secondary_keywords", "faq", "cta", "value_asset")) else 0,
        "structure_seo_aeo": 20 if (word_count >= 300 and sum(tag == "h1" for tag, _ in facts.headings) == 1
                                     and sum(tag == "h2" for tag, _ in facts.headings) >= 3
                                     and primary in text and "respuesta directa" in text) else 10,
        "evidence": min(15, source_count * 3),
        "faq_rank_math": 15 if (html.count("<!-- wp:rank-math/faq-block ") == 1
                                  and len(draft.get("faq", [])) >= 3) else 0,
        "conversion_asset": 15 if draft.get("cta") and draft.get("value_asset") else 0,
        "visual_briefs": 15 if draft.get("cover_spec") and draft.get("infographic_brief") else 0,
    }
    return sum(components.values()), components


def validate_and_build(decision: dict[str, Any], research: dict[str, Any], inventory: dict[str, Any],
                       draft: dict[str, Any], *, existing: dict[str, Any] | None = None,
                       skill_hashes: dict[str, str] | None = None) -> dict[str, Any]:
    """Valida evidencia y produce un paquete en memoria; nunca llama WordPress ni imagegen."""
    safe_data({"decision": decision, "research": research, "inventory": inventory, "draft": draft})
    reasons: list[str] = []
    action = decision.get("selected_action")
    if action not in {"create", "update"} or decision.get("publish_blocked") is not True:
        reasons.append("decisión no ejecutable o sin bloqueo de publicación")
    brief = decision.get("brief")
    if not isinstance(brief, dict) or not all(brief.get(key) for key in
            ("market", "sector", "funnel", "primary_keyword", "objective", "outline", "lead_magnet_or_tool")):
        reasons.append("brief de priorización incompleto")
    if inventory.get("complete") is not True or not isinstance(inventory.get("posts"), list):
        reasons.append("inventario real incompleto")
    sources = research.get("sources")
    if not isinstance(sources, list) or len(sources) < 5:
        reasons.append("se requieren al menos cinco fuentes verificadas")
        sources = []
    if any(urlsplit(source.get("url", "")).hostname not in OFFICIAL_HOSTS
           or source.get("verified") is not True for source in sources):
        reasons.append("fuentes no oficiales o no verificadas")
    if not research.get("approved_product_claims"):
        reasons.append("faltan características de producto aprobadas")
    if action == "update" and not existing:
        reasons.append("update requiere snapshot del artículo existente")
    if reasons:
        return _blocked(reasons, skill_hashes)

    try:
        html = _apply_update(existing or {}, draft) if action == "update" else draft["html"]
    except (KeyError, PackageBlocked) as exc:
        return _blocked([str(exc)], skill_hashes)
    facts = HtmlFacts(html)
    title, slug = draft.get("title", ""), draft.get("slug", "")
    required_draft = ("title", "excerpt", "slug", "primary_keyword", "secondary_keywords", "faq",
                      "cta", "value_asset", "cover_spec", "infographic_brief", "rank_math")
    if not all(draft.get(key) for key in required_draft):
        reasons.append("entrega editorial incompleta")
    if draft.get("primary_keyword") != decision["brief"].get("primary_keyword"):
        reasons.append("keyword no coincide con la decisión")
    if YEAR_RE.search(slug) or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", slug):
        reasons.append("slug inválido o contiene año")
    if action == "update":
        if slug != existing.get("slug") or title != existing.get("title"):
            reasons.append("update debe conservar slug y título salvo alcance separado")
        if decision.get("winner", {}).get("post_id") != existing.get("post_id"):
            reasons.append("post_id no coincide con la decisión")
    if len(title) > 65 or YEAR_RE.search(slug):
        reasons.append("título/slug fuera del contrato")
    h1 = [value for tag, value in facts.headings if tag == "h1"]
    if h1 != [title]:
        reasons.append("se requiere un H1 idéntico al título")
    if len(re.findall(r"\b[\wáéíóúüñ]+\b", " ".join(facts.text), re.I)) < 300:
        reasons.append("artículo incompleto: menos de 300 palabras")
    if not 1 <= len(draft.get("secondary_keywords", [])) <= 8:
        reasons.append("keywords secundarias incompletas")
    used_claims = draft.get("product_claims_used")
    if not isinstance(used_claims, list) or not set(used_claims) <= set(research.get("approved_product_claims", [])):
        reasons.append("claims de producto no aprobados")
    if "<script" in html.casefold() or "application/ld+json" in html.casefold():
        reasons.append("scripts o JSON-LD manual prohibidos")
    if html.count("<!-- wp:rank-math/faq-block ") != 1:
        reasons.append("se requiere un único bloque FAQ by Rank Math")
    faq_json = re.findall(r"<!-- wp:rank-math/faq-block (\{.*?\}) -->", html, re.S)
    try:
        questions = json.loads(faq_json[0])["questions"] if len(faq_json) == 1 else []
        if len(questions) != len(draft.get("faq", [])) or any(
                item.get("title") != expected.get("question") or item.get("content") != expected.get("answer")
                for item, expected in zip(questions, draft.get("faq", []))):
            reasons.append("FAQ visible no coincide con el bloque Rank Math")
    except (ValueError, KeyError, TypeError, IndexError):
        reasons.append("bloque FAQ Rank Math inválido")

    inventory_urls = {post.get("canonical_url") or post.get("url") for post in inventory["posts"]}
    declared_sources = {source["url"] for source in sources}
    product_links = set(research.get("approved_product_links", []))
    internal_links = []
    for url, anchor in facts.links:
        parsed = urlsplit(url)
        if parsed.hostname == "blog.alegra.com":
            if url not in inventory_urls:
                reasons.append(f"interlink inexistente en inventario: {url}")
            else:
                internal_links.append({"url": url, "anchor": anchor})
        elif url not in declared_sources | product_links:
            reasons.append(f"URL no respaldada: {url}")
    body_urls = {url for url, _ in facts.links}
    if not declared_sources <= body_urls:
        reasons.append("no todas las fuentes declaradas aparecen en el artículo")
    if not internal_links:
        reasons.append("falta al menos un interlink real")
    if len(set(item["url"] for item in internal_links)) != len(internal_links):
        reasons.append("interlinks duplicados")

    faq_questions = [item.get("question") for item in draft.get("faq", [])]
    if len(faq_questions) < 3 or len(set(faq_questions)) != len(faq_questions):
        reasons.append("FAQs incompletas o duplicadas")
    if not all(value in html for value in ("Preguntas frecuentes", "Fuentes", "En resumen", "#TipAlegra")):
        reasons.append("faltan secciones obligatorias México")
    cover = draft.get("cover_spec", {})
    if cover.get("aspect_ratio") != "16:9" or cover.get("generated") is not False or cover.get("style") != "hyperrealistic":
        reasons.append("especificación de portada incompleta")
    infographic = draft.get("infographic_brief", {})
    if infographic.get("size") != "1080x1080" or infographic.get("generated") is not False \
            or not 3 <= len(infographic.get("story_steps", [])) <= 5:
        reasons.append("brief de infografía narrativa incompleto")
    asset = draft.get("value_asset", {})
    if asset.get("type") not in {"tool", "calculator", "template", "download", "lead_magnet"} \
            or not asset.get("instructions") or not asset.get("specific_use"):
        reasons.append("herramienta o lead magnet incompleto")
    rank = draft.get("rank_math", {})
    if rank.get("write_status") != "AWAITING_RANK_MATH_APPROVAL" or rank.get("write_authorized") is not False \
            or not all(rank.get(k) for k in ("focus_keyword", "seo_title", "meta_description")):
        reasons.append("payload Rank Math debe quedar solo propuesto")
    if len(rank.get("seo_title", "")) > 60 or len(rank.get("meta_description", "")) > 160:
        reasons.append("metadata SEO excede límites editoriales")
    cta = draft.get("cta", {})
    parsed_cta = urlsplit(cta.get("url", ""))
    cta_query = parse_qs(parsed_cta.query or parsed_cta.fragment.partition("?")[2])
    if cta.get("url") not in product_links or cta_query.get("country") != ["mx"]:
        reasons.append("CTA no aprobado o fuera de México")

    score, components = _score(draft, html, facts, len(sources))
    if score < 75:
        reasons.append(f"score interno {score} inferior a 75")
    # Duplicación contra inventario con hash exacto: señal dura y determinista.
    content_hash = sha256(re.sub(r"\s+", " ", html).strip().encode()).hexdigest()
    if any(post.get("content_sha256") == content_hash and post.get("post_id") != (existing or {}).get("post_id")
           for post in inventory["posts"]):
        reasons.append("contenido duplicado en inventario")
    if action == "create" and any(
            normalize(post.get("primary_keyword") or "") == normalize(draft["primary_keyword"])
            or normalize(post.get("title") or "") == normalize(title)
            for post in inventory["posts"]):
        reasons.append("intención o título duplicado en inventario")
    if reasons:
        result = _blocked(reasons, skill_hashes)
        result["score"], result["score_components"] = score, components
        return result

    brief = {**decision["brief"], "operation": action, "preservation": (
        "reemplazos mínimos sobre snapshot existente" if action == "update" else "contenido nuevo")}
    metadata = {"title": title, "excerpt": draft["excerpt"], "slug": slug,
                "primary_keyword": draft["primary_keyword"], "secondary_keywords": draft["secondary_keywords"]}
    rank_payload = {"proposal": rank, "api_payload": None,
                    "reason": "Requiere aprobación humana posterior; no se escribe metadata."}
    artifacts = {"brief.json": brief, "article.html": html, "metadata.json": metadata,
                 "cover-spec.json": cover, "infographic-brief.json": infographic,
                 "value-asset.json": asset, "rank-math-proposal.json": rank_payload}
    manifest = {"version": 1, "state": "ready", "mode": "dry-run", "action": action,
                "target_post_id": (existing or {}).get("post_id"), "artifacts": sorted([*artifacts, "manifest.json", "validation.md"]),
                "sources": sources, "internal_links": internal_links, "score": score,
                "score_components": components, "skill_hashes": skill_hashes or {},
                "content_sha256": content_hash, "write_authorized": False,
                "publish_blocked": True, "images_generated": False}
    artifacts["manifest.json"] = manifest
    return {**manifest, "artifacts": artifacts, "validation": {"status": "PASS", "score": score,
            "checks": ["fuentes oficiales", "interlinks reales", "FAQ Rank Math", "recursos obligatorios",
                       "slug sin años", "metadata propuesta", "sin imágenes", "sin escritura WordPress"]}}


class DailyPackageGenerator:
    """Entrega las siete skills completas al productor y valida su resultado."""
    def __init__(self, root: Path, producer: Callable[[dict[str, Any]], dict[str, Any]]):
        self.root, self.producer = Path(root), producer

    def generate(self, decision, research, inventory, existing=None):
        documents, hashes = skill_context(self.root)
        if tuple(SKILLS) != ("alegra-base", "alegra-blog-ie", "ie-estrategia-editorial",
                             "ie-mexico-prompt-maestro", "on-page-seo-auditor",
                             "alegra-infografias-mx", "marketing70-conversion"):
            return _blocked(["catálogo obligatorio de skills alterado"], hashes)
        prompt = {"decision": decision, "research": research, "inventory": inventory,
                  "existing_article": existing, "skills": documents,
                  "constraints": ["dry-run", "no WordPress", "no imagegen", "no claims sin evidencia"]}
        draft = self.producer(prompt)
        return validate_and_build(decision, research, inventory, draft, existing=existing, skill_hashes=hashes)


def write_package(output_dir: Path, package: dict[str, Any]) -> None:
    safe_data(package)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=False, mode=0o700)
    if package["state"] == "ready":
        artifacts = package["artifacts"]
        for name, value in artifacts.items():
            path = output_dir / name
            text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
            path.write_text(text, encoding="utf-8"); os.chmod(path, 0o600)
        validation = output_dir / "validation.md"
        validation.write_text("# Validación previa a WordPress\n\nEstado: PASS\n\nScore: " + str(package["score"]) +
                              "\n\n- Dry-run.\n- WordPress no fue invocado.\n- Publish bloqueado.\n- Imágenes no generadas.\n", encoding="utf-8")
        os.chmod(validation, 0o600)
    else:
        path = output_dir / "blocked.json"
        path.write_text(json.dumps(package, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        os.chmod(path, 0o600)
