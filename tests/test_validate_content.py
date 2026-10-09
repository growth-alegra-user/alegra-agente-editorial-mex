from __future__ import annotations

import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from tools.validate_content import scan_secrets, validate_manifest


VALID_MANIFEST = {
    "url": "/blog/mejorar-flujo-de-caja/",
    "value_asset": {"type": "calculator", "name": "Calculadora de flujo de caja"},
    "visuals": {
        "cover": {"declared": True, "style": "hyperrealistic", "aspect_ratio": "16:9"},
        "infographic": {"declared": True, "style": "narrative"},
    },
}


class ManifestValidationTests(unittest.TestCase):
    def test_valid_manifest_passes(self) -> None:
        self.assertEqual(validate_manifest(VALID_MANIFEST), [])

    def test_url_with_year_fails(self) -> None:
        manifest = deepcopy(VALID_MANIFEST)
        manifest["url"] = "/blog/tendencias-2026/"
        self.assertTrue(any("años" in error for error in validate_manifest(manifest)))

    def test_missing_value_asset_fails(self) -> None:
        manifest = deepcopy(VALID_MANIFEST)
        manifest.pop("value_asset")
        self.assertTrue(any("herramienta" in error for error in validate_manifest(manifest)))

    def test_missing_cover_fails(self) -> None:
        manifest = deepcopy(VALID_MANIFEST)
        manifest["visuals"].pop("cover")
        self.assertTrue(any("portada" in error for error in validate_manifest(manifest)))

    def test_missing_infographic_fails(self) -> None:
        manifest = deepcopy(VALID_MANIFEST)
        manifest["visuals"].pop("infographic")
        self.assertTrue(any("infografía" in error for error in validate_manifest(manifest)))


class SecretScanTests(unittest.TestCase):
    def test_known_secret_pattern_is_reported(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            fake_key = "AK" + "IA" + "A" * 16
            (root / "unsafe.txt").write_text(fake_key, encoding="utf-8")
            findings = scan_secrets(root)
        self.assertEqual(len(findings), 1)
        self.assertIn("AWS access key", findings[0])

    def test_empty_example_variables_are_allowed(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            root = Path(temporary_directory)
            (root / ".env.example").write_text("API_KEY=\nPASSWORD=\n", encoding="utf-8")
            findings = scan_secrets(root)
        self.assertEqual(findings, [])


if __name__ == "__main__":
    unittest.main()
