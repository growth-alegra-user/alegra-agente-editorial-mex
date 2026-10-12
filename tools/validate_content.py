#!/usr/bin/env python3
"""Validaciones críticas para manifiestos y repositorios editoriales."""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from typing import Any, Iterable

import yaml


YEAR_PATTERN = re.compile(r"(?<!\d)(?:19|20)\d{2}(?!\d)")
ALLOWED_VALUE_ASSETS = {"tool", "calculator", "template", "download", "lead_magnet"}
SKIPPED_DIRECTORIES = {
    ".git",
    ".venv",
    "node_modules",
    "__pycache__",
    "generated",
    "output",
    "artifacts",
}
SECRET_PATTERNS = {
    "WordPress authorization": re.compile(
        r"(?im)^[ \t]*(?:WP_AUTH_HEADER|Authorization)[ \t]*[:=][ \t]*['\"]?(?:Bearer|Basic)[ \t]+[^\s'\"]+"
    ),
    "AWS access key": re.compile(r"AKIA[0-9A-Z]{16}"),
    "GitHub token": re.compile(r"gh[oprsu]_[A-Za-z0-9]{30,}"),
    "private key": re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
    "assigned credential": re.compile(
        r"(?im)^[ \t]*(?:api[_-]?key|access[_-]?token|auth[_-]?token|password|secret)[ \t]*[:=][ \t]*['\"]?[^\s'\"#][^\r\n]*$"
    ),
}


def validate_manifest(manifest: dict[str, Any]) -> list[str]:
    """Return all critical validation errors found in a content manifest."""
    errors: list[str] = []
    url = manifest.get("url")
    if not isinstance(url, str) or not url.strip():
        errors.append("Debe declararse una URL propuesta.")
    elif YEAR_PATTERN.search(url):
        errors.append("La URL propuesta no puede incluir años.")

    value_asset = manifest.get("value_asset")
    if not isinstance(value_asset, dict):
        errors.append("Debe declararse una herramienta o lead magnet relevante.")
    else:
        asset_type = value_asset.get("type")
        asset_name = value_asset.get("name")
        if asset_type not in ALLOWED_VALUE_ASSETS or not isinstance(asset_name, str) or not asset_name.strip():
            errors.append(
                "El recurso de valor debe tener nombre y un tipo permitido: "
                + ", ".join(sorted(ALLOWED_VALUE_ASSETS))
                + "."
            )

    visuals = manifest.get("visuals")
    cover = visuals.get("cover") if isinstance(visuals, dict) else None
    infographic = visuals.get("infographic") if isinstance(visuals, dict) else None
    if not isinstance(cover, dict) or cover.get("declared") is not True:
        errors.append("Debe declararse una portada.")
    elif cover.get("style") != "hyperrealistic" or str(cover.get("aspect_ratio")) != "16:9":
        errors.append("La portada declarada debe ser hiperrealista y tener formato 16:9.")
    if not isinstance(infographic, dict) or infographic.get("declared") is not True:
        errors.append("Debe declararse una infografía.")
    elif infographic.get("style") != "narrative":
        errors.append("La infografía declarada debe ser narrativa.")

    return errors


def _repository_files(root: Path) -> Iterable[Path]:
    for path in root.rglob("*"):
        if any(part in SKIPPED_DIRECTORIES for part in path.relative_to(root).parts):
            continue
        if path.is_file() and not path.is_symlink():
            yield path


def scan_secrets(root: Path) -> list[str]:
    """Find likely credentials without returning their contents."""
    findings: list[str] = []
    for path in _repository_files(root):
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        for label, pattern in SECRET_PATTERNS.items():
            if pattern.search(text):
                findings.append(f"{path.relative_to(root)}: posible {label}")
    return findings


def load_manifest(path: Path) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("El manifiesto debe ser un objeto YAML.")
    return data


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, help="Ruta al manifiesto YAML del contenido")
    parser.add_argument(
        "--repository",
        type=Path,
        default=Path(__file__).resolve().parents[1],
        help="Repositorio que se analizará en busca de secretos",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        errors = validate_manifest(load_manifest(args.manifest))
    except (OSError, ValueError, yaml.YAMLError) as exc:
        errors = [f"No fue posible leer el manifiesto: {exc}"]

    errors.extend(scan_secrets(args.repository.resolve()))
    if errors:
        print("VALIDACIÓN FALLIDA", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1

    print("Validaciones críticas superadas.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
