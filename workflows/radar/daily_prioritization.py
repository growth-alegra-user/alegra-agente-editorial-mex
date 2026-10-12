"""Motor determinista diario IE México: decide una acción, nunca escribe ni publica."""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from workflows.produccion.editorial_pipeline import safe_data
from workflows.radar.topic_selector import normalize


TARGET_FUNNEL = {"TOFU": 0.4, "MOFU": 0.4, "LEAD_MAGNET": 0.2}
VALID_ACTIONS = {"update", "create", "skip"}
REQUIRED_GA4 = {"sessions", "totalUsers", "screenPageViews", "engagedSessions"}


def _number(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _gsc(row: dict[str, Any]) -> dict[str, Any]:
    keys = list(row.get("keys", [])) + ["", "", "", ""]
    return {"url": keys[0], "query": keys[1], "country": keys[2], "device": keys[3],
            **{key: _number(row.get(key)) for key in ("clicks", "impressions", "ctr", "position")}}


def _ga4_by_path(rows: list[dict[str, Any]], metrics: list[str]) -> dict[str, dict[str, float]]:
    output: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for row in rows:
        dimensions = row.get("dimensionValues", [])
        values = row.get("metricValues", [])
        if not dimensions:
            continue
        path = str(dimensions[0].get("value", "")).split("?", 1)[0]
        for name, value in zip(metrics, values):
            output[path][name] += _number(value.get("value"))
    return {path: dict(values) for path, values in output.items()}


def _funnel_bonus(funnel: str, history: list[dict[str, Any]]) -> tuple[float, dict[str, Any]]:
    counts = Counter(item.get("funnel") for item in history if item.get("funnel") in TARGET_FUNNEL)
    projected_total = sum(counts.values()) + 1
    deficits = {name: target - counts[name] / max(1, sum(counts.values()))
                for name, target in TARGET_FUNNEL.items()}
    preferred = max(TARGET_FUNNEL, key=lambda name: (deficits[name], name))
    bonus = 12.0 if funnel == preferred else max(0.0, deficits.get(funnel, 0.0) * 20)
    projected = {name: (counts[name] + (name == funnel)) / projected_total for name in TARGET_FUNNEL}
    return bonus, {"target": TARGET_FUNNEL, "current_counts": dict(counts),
                   "preferred_next": preferred, "projected_after_selection": projected}


def _sector_bonus(sector: str, history: list[dict[str, Any]]) -> float:
    counts = Counter(normalize(str(item.get("sector", ""))) for item in history)
    return max(0.0, 8.0 - 2.0 * counts[normalize(sector)])


def _brief(candidate: dict[str, Any], inventory: list[dict[str, Any]]) -> dict[str, Any]:
    keyword = candidate["intent"]
    sector = candidate.get("sector") or "pymes general"
    interlinks = [p["canonical_url"] for p in inventory
                  if p.get("canonical_url") != candidate.get("url")
                  and (normalize(sector) in normalize(p.get("title", ""))
                       or normalize(keyword) in normalize(p.get("title", "")))][:5]
    asset = candidate.get("lead_magnet") or (
        f"Calculadora práctica de {keyword}" if candidate["funnel"] == "LEAD_MAGNET"
        else f"Plantilla descargable de {keyword}"
    )
    return {
        "market": "México", "audience": "dueños y líderes de pymes",
        "action": candidate["action"], "target_post_id": candidate.get("post_id"),
        "target_url": candidate.get("url"), "sector": sector, "funnel": candidate["funnel"],
        "primary_keyword": keyword,
        "secondary_keywords": candidate.get("secondary_keywords", []),
        "search_intent": candidate.get("search_intent", "resolver una decisión de negocio"),
        "working_title": candidate["title"],
        "objective": candidate.get("objective", f"Resolver {keyword} con enfoque práctico para pymes mexicanas."),
        "outline": candidate.get("outline") or [
            f"Qué debe saber una pyme sobre {keyword}", "Cómo aplicarlo paso a paso",
            "Errores frecuentes y cómo evitarlos", "Preguntas frecuentes",
        ],
        "aeo": ["respuesta directa al inicio", "tabla resumida", "FAQs con respuestas autosuficientes"],
        "product_connection": candidate.get("product") or "Alegra, solo donde resuelva naturalmente el problema",
        "lead_magnet_or_tool": asset, "recommended_interlinks": interlinks,
        "editorial_requirements": ["portada hiperrealista 16:9", "infografía narrativa", "Rank Math > 75 sin sobreoptimización"],
        "write_authorized": False, "publish_blocked": True,
    }


def _validate_inputs(data: dict[str, Any]) -> list[str]:
    missing = []
    snapshot = data.get("inventory", {})
    if snapshot.get("complete") is not True or not isinstance(snapshot.get("posts"), list):
        missing.append("inventario WordPress completo")
    if snapshot.get("rank_math_complete") is not True:
        missing.append("señales Rank Math completas")
    if not isinstance(data.get("radar_signals"), list):
        missing.append("radar editorial")
    if not data.get("gsc_current") or not data.get("gsc_previous"):
        missing.append("GSC actual y período comparable")
    metrics = set(data.get("ga4_metrics", []))
    if not data.get("ga4_rows") or not REQUIRED_GA4 <= metrics:
        missing.append("GA4 con sesiones, usuarios, vistas y engagement")
    queue = data.get("priorities")
    if not isinstance(queue, dict):
        missing.append("temas y productos prioritarios")
    history = data.get("monthly_history")
    if not isinstance(history, list):
        missing.append("historial mensual de funnel y sectores")
    return missing


def prioritize_daily(data: dict[str, Any]) -> dict[str, Any]:
    """Elige exactamente una acción. Empates: score, acción, post_id/intent normalizada."""
    safe_data(data)
    insufficient = _validate_inputs(data)
    if insufficient:
        return {"version": 1, "mode": "dry-run", "selected_action": "skip", "score": 0.0,
                "winner": None, "evidence_used": [], "why_it_won": "Datos insuficientes o inseguros.",
                "discarded_alternatives": [], "brief": None, "insufficient_data": insufficient,
                "write_authorized": False, "publish_blocked": True}

    snapshot = data["inventory"]
    inventory = snapshot["posts"]
    by_url = {p["canonical_url"].rstrip("/"): p for p in inventory if p.get("canonical_url")}
    current = [_gsc(row) for row in data["gsc_current"]]
    previous = {(r["url"], r["query"], r["country"], r["device"]): r
                for r in map(_gsc, data["gsc_previous"])}
    ga4 = _ga4_by_path(data["ga4_rows"], data["ga4_metrics"])
    history = data["monthly_history"]
    candidates: dict[tuple[str, str], dict[str, Any]] = {}

    def candidate(action: str, intent: str, *, post=None, title=None, **extra):
        key = (action, str(post["post_id"]) if post else normalize(intent))
        item = candidates.setdefault(key, {"action": action, "intent": intent,
            "post_id": post.get("post_id") if post else None,
            "url": post.get("canonical_url") if post else None,
            "title": title or (post.get("title") if post else intent.title()),
            "sector": extra.get("sector", "pymes general"), "funnel": extra.get("funnel", "TOFU"),
            "product": extra.get("product"), "lead_magnet": extra.get("lead_magnet"),
            "signals": [], "components": defaultdict(float)})
        for name in ("sector", "funnel", "product", "lead_magnet", "secondary_keywords", "outline", "objective"):
            if extra.get(name) is not None:
                item[name] = extra[name]
        return item

    # GSC: quick wins, pérdidas y canibalización por consulta.
    query_urls: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    for row in current:
        post = by_url.get(row["url"].rstrip("/"))
        if not post or not row["query"]:
            continue
        item = candidate("update", row["query"], post=post)
        query_urls[row["query"]][row["url"]] += row["clicks"]
        if 4 <= row["position"] <= 15:
            value = min(30.0, row["impressions"] / 40 + (16 - row["position"]))
            item["components"]["gsc_quick_win"] += value
            item["signals"].append({"kind": "gsc_quick_win", "position": row["position"], "impressions": row["impressions"]})
        old = previous.get((row["url"], row["query"], row["country"], row["device"]))
        if old:
            losses = {"clicks": old["clicks"] - row["clicks"],
                      "impressions": old["impressions"] - row["impressions"],
                      "positions": row["position"] - old["position"]}
            if any(value > 0 for value in losses.values()):
                severity = min(30.0, max(0, losses["clicks"]) + max(0, losses["impressions"]) / 100 + max(0, losses["positions"]) * 2)
                item["components"]["gsc_loss"] += severity
                item["signals"].append({"kind": "gsc_loss", **losses})

    for intent, urls in query_urls.items():
        if len(urls) > 1:
            canonical = sorted(urls, key=lambda url: (-urls[url], url))[0]
            post = by_url[canonical.rstrip("/")]
            item = candidate("update", intent, post=post)
            item["components"]["cannibalization"] += 18
            item["signals"].append({"kind": "cannibalization", "competing_urls": sorted(urls),
                                    "justification": "Se elige como canónica la URL con más clics para la intención."})

    # Inventario + Rank Math + antigüedad.
    now = datetime.fromisoformat(data.get("as_of") or datetime.now(timezone.utc).isoformat())
    for post in inventory:
        age = (now - datetime.fromisoformat(post["modified_at"])).days
        if age >= 180 or (type(post.get("seo_score")) is int and post["seo_score"] <= 75):
            intent = post.get("primary_keyword") or post["title"]
            item = candidate("update", intent, post=post)
            if age >= 180:
                item["components"]["staleness"] += min(20, age / 60)
                item["signals"].append({"kind": "stale", "days": age})
            if type(post.get("seo_score")) is int and post["seo_score"] <= 75:
                item["components"]["rank_math"] += min(15, (76 - post["seo_score"]) / 2)
                item["signals"].append({"kind": "rank_math", "score": post["seo_score"]})

    for finding in data["radar_signals"]:
        for post_id in finding.get("post_ids", []):
            post = next((row for row in inventory if row.get("post_id") == post_id), None)
            if post:
                item = candidate("update", post.get("primary_keyword") or post["title"], post=post)
                item["components"]["editorial_radar"] += 4
                item["signals"].append({"kind": "editorial_radar", "signal": finding.get("kind"),
                                        "evidence": finding.get("evidence")})

    # Radar y prioridades de Producto/Alegra.
    for source in ("topics", "regulatory_changes", "seo_opportunities"):
        for topic in data["priorities"].get(source, []):
            intent = topic.get("primary_keyword", "")
            matches = [p for p in inventory if normalize(p.get("primary_keyword") or "") == normalize(intent)]
            post = matches[0] if len(matches) == 1 else None
            action = "update" if post else "create"
            item = candidate(action, intent, post=post, title=topic.get("title"),
                sector=topic.get("sector", "pymes general"), funnel=topic.get("funnel", "TOFU"),
                product=topic.get("product"), lead_magnet=topic.get("lead_magnet"),
                secondary_keywords=topic.get("secondary_keywords", []), outline=topic.get("outline"),
                objective=topic.get("objective"))
            item["components"]["radar_demand"] += 8 * _number(topic.get("impact", 1))
            item["components"]["urgency"] += 6 * _number(topic.get("urgency", 1))
            item["components"]["effort"] -= 5 * max(1, _number(topic.get("effort", 1)))
            if topic.get("product"):
                item["components"]["product_proximity"] += 12
            item["signals"].append({"kind": source, "evidence": topic.get("evidence"),
                                    "product": topic.get("product")})

    # GA4, balance y rotación. Solo enriquece URLs existentes.
    for item in candidates.values():
        if item["url"]:
            metrics = ga4.get(urlsplit(item["url"]).path, {})
            sessions = metrics.get("sessions", 0)
            engaged = metrics.get("engagedSessions", 0)
            engagement = engaged / sessions if sessions else 0
            item["components"]["ga4_opportunity"] += min(15, sessions / 100) * (1 + max(0, .5 - engagement))
            item["signals"].append({"kind": "ga4", "sessions": sessions,
                                    "engaged_sessions": engaged, "engagement_rate_derived": round(engagement, 4)})
        funnel_bonus, balance = _funnel_bonus(item["funnel"], history)
        item["components"]["funnel_balance"] += funnel_bonus
        item["components"]["sector_rotation"] += _sector_bonus(item["sector"], history)
        item["balance"] = balance
        item["score"] = round(sum(item["components"].values()), 4)
        item["components"] = dict(item["components"])

    if not candidates:
        return {"version": 1, "mode": "dry-run", "selected_action": "skip", "score": 0.0,
                "winner": None, "evidence_used": [], "why_it_won": "No hay oportunidades verificables.",
                "discarded_alternatives": [], "brief": None, "insufficient_data": ["candidatos verificables"],
                "write_authorized": False, "publish_blocked": True}

    ranked = sorted(candidates.values(), key=lambda c: (-c["score"], c["action"], c.get("post_id") or 0, normalize(c["intent"])))
    winner = ranked[0]
    discarded = [{"action": item["action"], "post_id": item.get("post_id"), "intent": item["intent"],
                  "score": item["score"], "reason": f"Puntuación inferior a {winner['score']:.4f}."}
                 for item in ranked[1:]]
    why = (f"Ganó con {winner['score']:.4f} puntos por " +
           ", ".join(f"{name}={value:.2f}" for name, value in sorted(winner["components"].items()) if value))
    return {"version": 1, "mode": "dry-run", "selected_action": winner["action"],
            "score": winner["score"], "winner": winner, "evidence_used": winner["signals"],
            "why_it_won": why, "discarded_alternatives": discarded,
            "brief": _brief(winner, inventory), "insufficient_data": [],
            "write_authorized": False, "publish_blocked": True}


def markdown_report(result: dict[str, Any]) -> str:
    lines = ["# Priorización diaria IE México", "", f"**Acción:** `{result['selected_action']}`",
             f"**Puntuación:** {result['score']:.4f}", "", "## Por qué ganó", "", result["why_it_won"]]
    if result["insufficient_data"]:
        lines += ["", "## Datos insuficientes", ""] + [f"- {item}" for item in result["insufficient_data"]]
    lines += ["", "## Evidencia utilizada", ""]
    lines += [f"- `{json.dumps(item, ensure_ascii=False, sort_keys=True)}`" for item in result["evidence_used"]] or ["- Ninguna."]
    lines += ["", "## Alternativas descartadas", ""]
    lines += [f"- {item['action']} — {item['intent']} — {item['score']:.4f}: {item['reason']}" for item in result["discarded_alternatives"]] or ["- Ninguna."]
    if result["brief"]:
        lines += ["", "## Brief editorial", "", "```json", json.dumps(result["brief"], ensure_ascii=False, indent=2, sort_keys=True), "```"]
    lines += ["", "_Dry-run: ninguna escritura ni publicación fue autorizada._", ""]
    return "\n".join(lines)


def write_outputs(output_dir: Path, result: dict[str, Any]) -> None:
    safe_data(result)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=False, mode=0o700)
    decision = output_dir / "decision.json"
    report = output_dir / "report.md"
    decision.write_text(json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    report.write_text(markdown_report(result), encoding="utf-8")
    os.chmod(decision, 0o600)
    os.chmod(report, 0o600)
