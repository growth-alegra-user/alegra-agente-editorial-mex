"""Integra inventario, GSC y GA4 en oportunidades editoriales trazables."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, asdict
from typing import Any, Iterable
from urllib.parse import urlsplit


@dataclass(frozen=True)
class Opportunity:
    kind: str
    key: str
    url: str | None
    evidence: str
    priority: float

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _gsc_record(row: dict[str, Any]) -> dict[str, Any]:
    keys = list(row.get("keys", [])) + ["", "", "", ""]
    return {
        "url": keys[0], "query": keys[1], "country": keys[2], "device": keys[3],
        "clicks": float(row.get("clicks", 0)),
        "impressions": float(row.get("impressions", 0)),
        "ctr": float(row.get("ctr", 0)),
        "position": float(row.get("position", 0)),
    }


def _inventory_urls(inventory: Iterable[dict[str, Any]]) -> set[str]:
    return {str(p.get("link") or p.get("url") or "").rstrip("/") for p in inventory}


def detect_opportunities(
    inventory: list[dict[str, Any]],
    current_gsc: list[dict[str, Any]],
    previous_gsc: list[dict[str, Any]],
    ga4_rows: list[dict[str, Any]],
    ga4_metrics: list[str],
) -> list[Opportunity]:
    """Detecta actualización, nuevo, canibalización, crecimiento y pérdida."""
    del ga4_metrics  # Los valores enriquecen evidencia de página cuando existen.
    current = [_gsc_record(r) for r in current_gsc]
    previous = [_gsc_record(r) for r in previous_gsc]
    known_urls = _inventory_urls(inventory)
    output: list[Opportunity] = []

    current_by_pair = {(r["url"], r["query"]): r for r in current}
    previous_by_pair = {(r["url"], r["query"]): r for r in previous}
    ga_by_path: dict[str, list[str]] = {}
    for row in ga4_rows:
        dims = row.get("dimensionValues", [])
        if dims:
            ga_by_path[dims[0].get("value", "")] = [v.get("value", "0") for v in row.get("metricValues", [])]

    query_pages: dict[str, set[str]] = defaultdict(set)
    for r in current:
        if r["query"] and r["impressions"]:
            query_pages[r["query"]].add(r["url"])
        if r["impressions"] >= 100 and (r["position"] > 8 or r["ctr"] < 0.02):
            path = urlsplit(r["url"]).path
            engagement = ga_by_path.get(path)
            suffix = f"; GA4={','.join(engagement)}" if engagement else ""
            output.append(Opportunity(
                "update", r["query"], r["url"],
                f"{int(r['impressions'])} impresiones, CTR {r['ctr']:.1%}, posición {r['position']:.1f}{suffix}",
                r["impressions"] * max(r["position"] - 3, 1),
            ))

        old = previous_by_pair.get((r["url"], r["query"]))
        if old and old["clicks"]:
            change = (r["clicks"] - old["clicks"]) / old["clicks"]
            if change <= -0.25:
                output.append(Opportunity("loss", r["query"], r["url"], f"clics {change:+.0%} vs periodo anterior", abs(change) * old["clicks"]))
            elif change >= 0.25:
                output.append(Opportunity("growth", r["query"], r["url"], f"clics {change:+.0%} vs periodo anterior", change * r["clicks"]))

        if r["url"].rstrip("/") not in known_urls and r["impressions"] >= 20:
            output.append(Opportunity("new_content", r["query"], None, "consulta con demanda sin URL del inventario", r["impressions"]))

    for query, urls in query_pages.items():
        if len(urls) > 1:
            impressions = sum(current_by_pair.get((url, query), {}).get("impressions", 0) for url in urls)
            output.append(Opportunity("cannibalization", query, None, f"{len(urls)} URLs compiten", impressions * len(urls)))

    # Evita ruido duplicado conservando la evidencia de mayor prioridad.
    unique: dict[tuple[str, str, str | None], Opportunity] = {}
    for item in output:
        key = (item.kind, item.key, item.url)
        if key not in unique or item.priority > unique[key].priority:
            unique[key] = item
    return sorted(unique.values(), key=lambda item: (-item.priority, item.kind, item.key))
