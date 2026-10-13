#!/usr/bin/env python3
"""Envía a Google Chat un reporte JSON operativo ya terminado."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from workflows.reportes.google_chat import GoogleChatNotifier, NotificationError


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--receipt-dir", type=Path,
                        help="Directorio de recibos idempotentes; por defecto junto al reporte")
    args = parser.parse_args(argv)
    try:
        report = json.loads(args.report.read_text(encoding="utf-8"))
        result = GoogleChatNotifier().send(report, args.receipt_dir or args.report.parent / ".gchat-receipts")
        print(json.dumps({"sent": result.sent, "duplicate": result.duplicate,
                          "category": result.category}, ensure_ascii=False))
        return 0 if result.sent or result.duplicate else 1
    except (OSError, ValueError, NotificationError):
        print(json.dumps({"sent": False, "duplicate": False, "category": "safe_failure"}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
