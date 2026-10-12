#!/usr/bin/env python3
"""Ejecuta el radar IE México usando únicamente lecturas de Google y WordPress."""

from __future__ import annotations

import argparse
import json
from datetime import date, timedelta
from pathlib import Path

from tools.wordpress_client import WordPressClient
from workflows.analitica.google_sources import build_sources, closed_date_range
from workflows.radar.performance_radar import detect_opportunities


def run(days: int, *, today: date | None = None) -> dict:
    gsc, ga4 = build_sources()
    current_start, current_end = closed_date_range(days, today=today)
    previous_end_date = date.fromisoformat(current_start) - timedelta(days=1)
    previous_start = previous_end_date - timedelta(days=days - 1)
    current_gsc = gsc.rows(current_start, current_end)
    previous_gsc = gsc.rows(previous_start.isoformat(), previous_end_date.isoformat())
    ga_property = ga4.discover_mexico_property(current_start, current_end)
    ga_rows, ga_metrics = ga4.rows(ga_property, current_start, current_end)
    inventory = WordPressClient().inventory()
    opportunities = detect_opportunities(inventory, current_gsc, previous_gsc, ga_rows, ga_metrics)
    return {
        "range": {"start": current_start, "end": current_end, "data_state": "final"},
        "verified_properties": {
            "gsc": "https://blog.alegra.com/",
            "gsc_scope": "https://blog.alegra.com/mexico/",
            "ga4": {"resource": ga_property.resource_name, "display_name": ga_property.display_name},
        },
        "counts": {"wordpress": len(inventory), "gsc": len(current_gsc), "ga4": len(ga_rows)},
        "ga4_metrics": ga_metrics,
        "opportunities": [o.to_dict() for o in opportunities],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=28)
    parser.add_argument("--output", type=Path, help="JSON sin credenciales; opcional")
    args = parser.parse_args()
    result = run(args.days)
    rendered = json.dumps(result, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(rendered + "\n", encoding="utf-8")
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
