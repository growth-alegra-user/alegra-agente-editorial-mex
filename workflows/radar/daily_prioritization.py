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
from workflows.editorial_policy import load_decision_policy
from workflows.radar.topic_selector import normalize


TARGET_FUNNEL = {"TOFU": 0.4, "MOFU": 0.4, "LEAD_MAGNET": 0.2}
WORK_TYPES = ("optimization", "cluster_consolidation", "new_content")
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


def _historical_work_type(item: dict[str, Any]) -> str | None:
    explicit = item.get("work_type") or item.get("action_type")
    if explicit in WORK_TYPES:
        return explicit
    if item.get("action") == "create":
        return "new_content"
    if item.get("action") in {"consolidate", "redirect", "differentiate"}:
        return "cluster_consolidation"
    if item.get("action") in {"update", "optimize"}:
        return "optimization"
    return None


def _mix_state(history: list[dict[str, Any]], targets: dict[str, float], available: set[str]) -> dict[str, Any]:
    """Determina el tipo más deficitario dentro de una ventana ya filtrada a 45 días."""
    counts = Counter(filter(None, (_historical_work_type(item) for item in history)))
    total = sum(counts.values())
    deficits = {name: targets[name] * (total + 1) - counts[name] for name in WORK_TYPES}
    preferred = max(available, key=lambda name: (deficits[name], targets[name], name)) if available else None
    return {"window_days": 45, "target": targets, "current_counts": dict(counts),
            "deficits_for_next_selection": deficits, "preferred_next": preferred}


def _primary_source_present(item: dict[str, Any]) -> bool:
    if item.get("primary_sources"):
        return True
    return any(signal.get("kind") in {"gsc_quick_win", "gsc_loss", "ga4", "rank_math"}
               for signal in item.get("signals", []))


def _hard_blocks(item: dict[str, Any], requested_operation: str | None = None) -> list[str]:
    blocks = []
    if not _primary_source_present(item):
        blocks.append("missing_primary_sources")
    if item.get("unresolved_cannibalization"):
        blocks.append("unresolved_cannibalization")
    if item.get("duplicate_search_intent"):
        blocks.append("duplicate_search_intent")
    if item.get("direct_mutation_required"):
        blocks.append("direct_mutation_of_published_post")
    if requested_operation == "publish" or item.get("requested_operation") == "publish":
        blocks.append("publish_attempt")
    return blocks


def _new_content_last_7_days(history: list[dict[str, Any]], as_of: datetime) -> int:
    total = 0
    for item in history:
        if _historical_work_type(item) != "new_content" or not item.get("selected_at"):
            continue
        try:
            age = as_of - datetime.fromisoformat(item["selected_at"])
        except (TypeError, ValueError):
            continue
        try:
            seconds = age.total_seconds()
        except (TypeError, ValueError):
            continue
        if 0 <= seconds <= 7 * 86400:
            total += 1
    return total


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


def prioritize_daily(data: dict[str, Any], policy: dict[str, Any] | None = None) -> dict[str, Any]:
    """Elige exactamente una acción. Empates: score, acción, post_id/intent normalizada."""
    safe_data(data)
    policy = policy or load_decision_policy()
    insufficient = _validate_inputs(data)
    if insufficient:
        return {"version": 2, "mode": "dry-run", "selected_action": "skip", "score": 0.0,
                "winner": None, "evidence_used": [], "why_it_won": "Datos insuficientes o inseguros.",
                "discarded_alternatives": [], "brief": None, "insufficient_data": insufficient,
                "hard_blocks": [], "write_authorized": False, "publish_blocked": True,
                "max_drafts_per_run": policy["governance"]["max_drafts_per_run"]}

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
            "work_type": "new_content" if action == "create" else "optimization",
            "signals": [], "components": defaultdict(float)})
        for name in ("sector", "funnel", "product", "lead_magnet", "secondary_keywords", "outline", "objective",
                     "impact", "effort", "urgency",
                     "primary_sources", "requested_operation", "direct_mutation_required"):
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

    resolutions = data.get("intent_resolutions") if isinstance(data.get("intent_resolutions"), dict) else {}
    for intent, urls in query_urls.items():
        if len(urls) > 1:
            resolution = resolutions.get(normalize(intent), {})
            canonical = resolution.get("owner_url")
            resolved = canonical in urls and bool(resolution.get("treatment"))
            if not resolved:
                canonical = sorted(urls, key=lambda url: (-urls[url], url))[0]
            for url in urls:
                competing = by_url[url.rstrip("/")]
                competing_item = candidate("update", intent, post=competing)
                competing_item["unresolved_cannibalization"] = not resolved
            post = by_url[canonical.rstrip("/")]
            item = candidate("update", intent, post=post)
            item["work_type"] = "cluster_consolidation"
            if resolved:
                item["components"]["resolved_intent_owner"] += policy["priority_weights"]["resolved_intent_owner"]
            item["signals"].append({"kind": "cannibalization", "competing_urls": sorted(urls),
                                    "resolved": resolved, "intent_owner": canonical if resolved else None,
                                    "treatment": resolution.get("treatment") if resolved else None})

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
                objective=topic.get("objective"), primary_sources=topic.get("primary_sources"),
                requested_operation=topic.get("requested_operation"),
                direct_mutation_required=topic.get("direct_mutation_required"))
            requested_type = topic.get("work_type")
            if requested_type in WORK_TYPES and not (action == "create" and requested_type != "new_content"):
                item["work_type"] = requested_type
            if len(matches) > 1:
                item["duplicate_search_intent"] = True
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
        item["hard_blocks"] = _hard_blocks(item, data.get("requested_operation"))
        if (item["work_type"] == "new_content"
                and _new_content_last_7_days(history, now) >= policy["mix_next_45_days"]["max_new_articles_per_week"]):
            item["hard_blocks"].append("new_content_weekly_cap")

    if not candidates:
        return {"version": 2, "mode": "dry-run", "selected_action": "skip", "score": 0.0,
                "winner": None, "evidence_used": [], "why_it_won": "No hay oportunidades verificables.",
                "discarded_alternatives": [], "brief": None, "insufficient_data": ["candidatos verificables"],
                "hard_blocks": [], "write_authorized": False, "publish_blocked": True,
                "max_drafts_per_run": policy["governance"]["max_drafts_per_run"]}

    eligible = [item for item in candidates.values() if not item["hard_blocks"]]
    if not eligible:
        blocked = sorted(candidates.values(), key=lambda c: (-c["score"], normalize(c["intent"])))
        return {"version": 2, "mode": "dry-run", "selected_action": "skip", "score": 0.0,
                "winner": None, "evidence_used": [], "why_it_won": "Todas las oportunidades tienen bloqueos duros.",
                "discarded_alternatives": [{"action": item["action"], "post_id": item.get("post_id"),
                    "intent": item["intent"], "score": item["score"],
                    "reason": ", ".join(item["hard_blocks"])} for item in blocked],
                "brief": None, "insufficient_data": [], "hard_blocks": sorted({block for item in blocked for block in item["hard_blocks"]}),
                "write_authorized": False, "publish_blocked": True,
                "max_drafts_per_run": policy["governance"]["max_drafts_per_run"]}
    targets = {name: policy["mix_next_45_days"][name] for name in WORK_TYPES}
    mix = _mix_state(history, targets, {item["work_type"] for item in eligible})
    preferred = [item for item in eligible if item["work_type"] == mix["preferred_next"]]
    ranked = sorted(preferred, key=lambda c: (-c["score"], c["action"], c.get("post_id") or 0, normalize(c["intent"])))
    winner = ranked[0]
    discarded = [{"action": item["action"], "post_id": item.get("post_id"), "intent": item["intent"],
                  "score": item["score"], "reason": (f"Puntuación inferior a {winner['score']:.4f}."
                  if item["work_type"] == winner["work_type"] else f"Fuera del tipo deficitario {winner['work_type']}.")}
                 for item in eligible if item is not winner]
    discarded += [{"action": item["action"], "post_id": item.get("post_id"), "intent": item["intent"],
                   "score": item["score"], "reason": ", ".join(item["hard_blocks"])}
                  for item in candidates.values() if item["hard_blocks"]]
    why = (f"Ganó con {winner['score']:.4f} puntos por " +
           ", ".join(f"{name}={value:.2f}" for name, value in sorted(winner["components"].items()) if value))
    historical_sources = [{"name": item["name"], "role": item["role"], "sha256": item["sha256"]}
                          for item in policy["source_documents"]]
    cannibalization = next((signal for signal in winner["signals"] if signal.get("kind") == "cannibalization"), {})
    affected_urls = sorted({winner["url"]} | {url for signal in winner["signals"]
                           for url in signal.get("competing_urls", [])} - {None})
    decision = {
        "action_type": winner["work_type"],
        "intent_owner": cannibalization.get("intent_owner") or winner.get("url"),
        "affected_urls": affected_urls,
        "live_signals": winner["signals"],
        "historical_sources": historical_sources,
        "impact_effort_urgency": {name: winner.get(name) for name in ("impact", "effort", "urgency")},
        "cannibalization_treatment": cannibalization.get("treatment"),
        "status": "proposed",
        "edit_url_if_draft": None,
        "editorial_score": winner["score"],
        "rank_math_score_or_unavailable": next((signal["score"] for signal in winner["signals"]
                                                 if signal.get("kind") == "rank_math"), "no disponible"),
    }
    return {"version": 2, "mode": "dry-run", "selected_action": winner["action"],
            "score": winner["score"], "winner": winner, "evidence_used": winner["signals"],
            "why_it_won": why, "discarded_alternatives": discarded,
            "brief": _brief(winner, inventory), "insufficient_data": [],
            "mix_45_days": mix, "historical_sources": historical_sources,
            "decision": decision,
            "hard_blocks": [], "write_authorized": False, "publish_blocked": True,
            "max_drafts_per_run": policy["governance"]["max_drafts_per_run"]}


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
