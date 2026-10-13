#!/usr/bin/env python3
"""Materializa un paquete editorial diario validado; siempre dry-run."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from workflows.produccion.daily_package import DailyPackageGenerator, write_package


ROOT = Path(__file__).resolve().parents[1]


def _read(path: Path | None):
    return json.loads(path.read_text(encoding="utf-8")) if path else None


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--decision", type=Path, required=True)
    parser.add_argument("--research", type=Path, required=True)
    parser.add_argument("--inventory", type=Path, required=True)
    parser.add_argument("--draft", type=Path, required=True,
                        help="Entrega del productor editorial de confianza")
    parser.add_argument("--existing", type=Path, help="Snapshot obligatorio para update")
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args(argv)
    output = args.output_dir.resolve()
    try:
        if output.is_relative_to(ROOT) and not output.is_relative_to(ROOT / "artifacts"):
            raise ValueError("salida versionable rechazada")
        draft = _read(args.draft)
        producer = lambda prompt: draft  # El prompt incluye las siete skills; este adaptador solo materializa.
        package = DailyPackageGenerator(ROOT, producer).generate(
            _read(args.decision), _read(args.research), _read(args.inventory), _read(args.existing))
        write_package(output, package)
        print(json.dumps({"state": package["state"], "score": package["score"],
                          "output_dir": str(output), "publish_blocked": True,
                          "images_generated": False}, ensure_ascii=False))
        return 0 if package["state"] == "ready" else 2
    except Exception:
        print(json.dumps({"state": "blocked", "reason": "Datos o configuración inseguros.",
                          "publish_blocked": True, "images_generated": False}, ensure_ascii=False))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
