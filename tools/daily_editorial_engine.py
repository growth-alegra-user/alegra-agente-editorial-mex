#!/usr/bin/env python3
"""Prioriza una acción editorial diaria IE México; siempre dry-run y solo lectura."""

from __future__ import annotations

import argparse
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path

import yaml

from workflows.analitica.google_sources import (
    GoogleConfigurationError,
    build_sources,
    closed_date_range,
)
from workflows.radar.daily_prioritization import prioritize_daily, write_outputs
from workflows.radar.editorial_radar import signals
from workflows.radar.inventory import InventoryCollector, InventoryError


ROOT = Path(__file__).resolve().parents[1]


def collect_inputs(days: int, priorities: Path, history: Path | None) -> dict:
    snapshot = InventoryCollector().collect()
    radar_signals = signals(snapshot) if snapshot.get("complete") else []
    gsc, ga4 = build_sources()
    start, end = closed_date_range(days)
    previous_end = date.fromisoformat(start) - timedelta(days=1)
    previous_start = previous_end - timedelta(days=days - 1)
    current = gsc.rows(start, end)
    previous = gsc.rows(previous_start.isoformat(), previous_end.isoformat())
    prop = ga4.discover_mexico_property(start, end)
    ga_rows, ga_metrics = ga4.rows(prop, start, end)
    monthly_history = []
    if history and history.exists():
        loaded = json.loads(history.read_text(encoding="utf-8"))
        monthly_history = loaded if isinstance(loaded, list) else None
    return {"as_of": datetime.now(timezone.utc).isoformat(), "inventory": snapshot,
            "radar_signals": radar_signals,
            "gsc_current": current, "gsc_previous": previous,
            "ga4_rows": ga_rows, "ga4_metrics": ga_metrics,
            "priorities": yaml.safe_load(priorities.read_text(encoding="utf-8")),
            "monthly_history": monthly_history}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Fixture JSON local; omitir para fuentes reales de solo lectura")
    parser.add_argument("--priorities", type=Path, default=ROOT / "config/product-topics.yaml")
    parser.add_argument("--history", type=Path, default=ROOT / "artifacts/editorial-history.json")
    parser.add_argument("--days", type=int, default=28)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "artifacts/daily-prioritization" /
                        datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))
    args = parser.parse_args(argv)
    try:
        output = args.output_dir.resolve()
        if output.is_relative_to(ROOT) and not output.is_relative_to(ROOT / "artifacts"):
            raise InventoryError("La salida debe estar en artifacts/ o fuera del repositorio.")
        data = json.loads(args.input.read_text(encoding="utf-8")) if args.input else collect_inputs(args.days, args.priorities, args.history)
        result = prioritize_daily(data)
        write_outputs(output, result)
        print(json.dumps({"selected_action": result["selected_action"], "score": result["score"],
                          "output_dir": str(output), "publish_blocked": True}, ensure_ascii=False))
        return 0 if result["selected_action"] != "skip" else 2
    except GoogleConfigurationError:
        print(json.dumps({"selected_action": "skip", "score": 0,
                          "reason": "Configuración de Google ausente o inválida.",
                          "reason_code": "google_credentials_invalid",
                          "publish_blocked": True}, ensure_ascii=False))
        return 2
    except Exception:
        print(json.dumps({"selected_action": "skip", "score": 0, "reason": "Datos o configuración inseguros.",
                          "publish_blocked": True}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
