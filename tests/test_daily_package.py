from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from tools.wordpress_client import PublishingDisabledError, WordPressClient
from workflows.produccion.daily_package import DailyPackageGenerator, validate_and_build, write_package


ROOT = Path(__file__).resolve().parents[1]


def inputs(action="create"):
    internal = "https://blog.alegra.com/mexico/articulo-real/"
    cta = ("https://app.alegra.com/user/register/?country=mx&utm_source=blog&"
           "utm_medium=bofu-cta&utm_campaign=control-inventarios&utm_content=cta-final")
    sources = [{"title": f"Fuente oficial ficticia {i}", "url": f"https://www.sat.gob.mx/fuente-fixture-{i}",
                "institution": "SAT", "consulted_at": "2026-10-12", "verified": True} for i in range(5)]
    faq = [{"question": f"¿Pregunta operativa ficticia {i}?", "answer": f"Respuesta directa ficticia {i}."} for i in range(1, 4)]
    block = [{"id": f"faq-{i}", "title": q["question"], "content": q["answer"], "visible": True}
             for i, q in enumerate(faq, 1)]
    source_html = "".join(f'<li><a href="{s["url"]}">{s["title"]}</a></li>' for s in sources)
    html = f'''<!-- wp:heading {{"level":1}} --><h1>Control de inventarios para restaurantes</h1><!-- /wp:heading -->
<!-- wp:paragraph --><p>Respuesta directa: un control de inventarios ordena entradas, salidas y mermas del restaurante. Esta guía ficticia explica un proceso verificable para tomar decisiones sin inventar cifras ni promesas de producto.</p><!-- /wp:paragraph -->
<!-- wp:paragraph --><p>{' '.join('detalle-ficticio-' + str(i) for i in range(320))}</p><!-- /wp:paragraph -->
<!-- wp:heading --><h2>¿Qué problema resuelve el control?</h2><!-- /wp:heading --><p>Permite reconocer movimientos y documentar decisiones operativas con evidencia.</p>
<!-- wp:heading --><h2>¿Cómo aplicar el proceso?</h2><!-- /wp:heading --><p>Registra, compara y revisa cada movimiento con la plantilla propuesta.</p>
<div style="background:#e0f7f4">🚀 <strong>#TipAlegra</strong><p>Usa únicamente funciones aprobadas para organizar el negocio.</p></div>
<p><a href="{internal}">Guía real relacionada</a></p>
<!-- wp:heading --><h2>Preguntas frecuentes</h2><!-- /wp:heading -->
<!-- wp:rank-math/faq-block {json.dumps({"questions": block}, ensure_ascii=False)} -->
{''.join(f'<h3>{q["question"]}</h3><p>{q["answer"]}</p>' for q in faq)}<!-- /wp:rank-math/faq-block -->
<!-- wp:heading --><h2>Fuentes</h2><!-- /wp:heading --><ul>{source_html}</ul>
<!-- wp:heading --><h2>👓 En resumen</h2><!-- /wp:heading --><p>El control documentado ayuda a decidir con claridad.</p>
<p><a href="{cta}">Organiza la operación con Alegra</a></p>'''
    brief = {"market": "México", "sector": "restaurantes", "funnel": "MOFU",
             "primary_keyword": "control de inventarios", "recommended_interlinks": [internal],
             "objective": "Ordenar movimientos de inventario", "outline": ["Problema", "Proceso", "FAQ"],
             "lead_magnet_or_tool": "Plantilla de inventario para restaurantes"}
    decision = {"selected_action": action, "publish_blocked": True,
                "winner": {"post_id": 9 if action == "update" else None}, "brief": brief}
    research = {"sources": sources, "approved_product_claims": ["Organización administrativa"],
                "approved_product_links": [cta]}
    inventory = {"complete": True, "posts": [{"post_id": 3, "canonical_url": internal,
                  "title": "Artículo real", "content_sha256": "different"}]}
    draft = {"title": "Control de inventarios para restaurantes", "excerpt": "Proceso práctico para ordenar movimientos.",
             "slug": "control-inventarios-restaurantes", "primary_keyword": "control de inventarios",
             "secondary_keywords": ["inventario para restaurantes", "control de mermas"], "html": html, "faq": faq,
             "product_claims_used": ["Organización administrativa"],
             "cta": {"text": "Organiza la operación con Alegra", "url": cta, "funnel": "MOFU"},
             "value_asset": {"type": "template", "name": "Plantilla de inventario para restaurantes",
                             "specific_use": "Registrar entradas, salidas y mermas", "instructions": ["Copia el formato", "Registra movimientos"]},
             "cover_spec": {"generated": False, "aspect_ratio": "16:9", "style": "hyperrealistic",
                            "scene": "Restaurante mexicano realista con responsable revisando inventario", "brand_palette": ["#18283F", "#00D6BC"]},
             "infographic_brief": {"generated": False, "size": "1080x1080", "narrative": "Problema a control",
                                   "story_steps": ["Detecta", "Registra", "Decide"], "max_words": 70,
                                   "palette": ["#18283F", "#00D6BC"], "institutional_footer": "Alegra | IE México"},
             "rank_math": {"focus_keyword": "control de inventarios", "seo_title": "Control de inventarios para restaurantes",
                           "meta_description": "Aprende a organizar el control de inventarios de un restaurante con un proceso práctico y una plantilla útil en México.",
                           "write_status": "AWAITING_RANK_MATH_APPROVAL", "write_authorized": False}}
    existing = None
    if action == "update":
        existing_html = html.replace("documentar decisiones operativas", "conservar decisiones operativas")
        existing = {"post_id": 9, "title": draft["title"], "slug": draft["slug"], "content": existing_html}
        draft["replacements"] = [{"before": "conservar decisiones operativas", "after": "documentar decisiones operativas"}]
    return decision, research, inventory, draft, existing


class DailyPackageTests(unittest.TestCase):
    def test_create_builds_complete_package_and_all_skill_context(self):
        decision, research, inventory, draft, _ = inputs()
        seen = {}
        def producer(prompt):
            seen.update(prompt)
            return draft
        result = DailyPackageGenerator(ROOT, producer).generate(decision, research, inventory)
        self.assertEqual(result["state"], "ready")
        self.assertGreaterEqual(result["score"], 75)
        self.assertEqual(len([name for name in seen["skills"] if name.endswith("/SKILL.md")]), 7)
        self.assertTrue({"brief.json", "article.html", "manifest.json", "rank-math-proposal.json"} <= set(result["artifacts"]))

    def test_update_applies_only_explicit_replacements_and_preserves_rest(self):
        decision, research, inventory, draft, existing = inputs("update")
        result = validate_and_build(decision, research, inventory, draft, existing=existing)
        self.assertEqual(result["state"], "ready")
        expected = existing["content"].replace("conservar decisiones operativas", "documentar decisiones operativas", 1)
        self.assertEqual(result["artifacts"]["article.html"], expected)
        self.assertEqual(result["target_post_id"], 9)

    def test_missing_trusted_data_blocks_with_reasons(self):
        decision, research, inventory, draft, _ = inputs()
        research["sources"] = []
        research["approved_product_claims"] = []
        result = validate_and_build(decision, research, inventory, draft)
        self.assertEqual(result["state"], "blocked")
        self.assertGreaterEqual(len(result["reasons"]), 2)

    def test_slug_with_year_is_blocked(self):
        decision, research, inventory, draft, _ = inputs()
        draft["slug"] += "-2026"
        self.assertEqual(validate_and_build(decision, research, inventory, draft)["state"], "blocked")

    def test_non_inventory_interlink_is_blocked(self):
        decision, research, inventory, draft, _ = inputs()
        draft["html"] = draft["html"].replace("/articulo-real/", "/inventado/")
        result = validate_and_build(decision, research, inventory, draft)
        self.assertEqual(result["state"], "blocked")
        self.assertTrue(any("interlink inexistente" in reason for reason in result["reasons"]))

    def test_faq_must_be_native_unique_and_matching(self):
        decision, research, inventory, draft, _ = inputs()
        draft["html"] = draft["html"].replace("<!-- wp:rank-math/faq-block ", "<!-- wp:html ", 1)
        result = validate_and_build(decision, research, inventory, draft)
        self.assertEqual(result["state"], "blocked")
        self.assertTrue(any("FAQ" in reason for reason in result["reasons"]))

    def test_visual_and_value_resources_are_required_but_not_generated(self):
        decision, research, inventory, draft, _ = inputs()
        draft["cover_spec"] = {}
        result = validate_and_build(decision, research, inventory, draft)
        self.assertEqual(result["state"], "blocked")
        self.assertFalse(result["images_generated"])

    def test_score_below_minimum_blocks(self):
        decision, research, inventory, draft, _ = inputs()
        draft["html"] = draft["html"].replace("Respuesta directa", "Introducción")
        draft["cover_spec"] = {}
        draft["infographic_brief"] = {}
        draft["value_asset"] = {}
        result = validate_and_build(decision, research, inventory, draft)
        self.assertEqual(result["state"], "blocked")
        self.assertLess(result["score"], 75)

    @unittest.skipIf(
        os.name == 'nt',
        'Windows no aplica permisos POSIX: chmod(0o600) no cambia el modo y devuelve 0o666. '
        'La garantía se verifica en el servidor Linux donde corre el agente.',
    )
    def test_package_files_private_and_rank_math_not_writable(self):
        decision, research, inventory, draft, _ = inputs()
        result = validate_and_build(decision, research, inventory, draft)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "package"
            write_package(path, result)
            mode = (path / "manifest.json").stat().st_mode & 0o777
            rank = json.loads((path / "rank-math-proposal.json").read_text())
        self.assertEqual(mode, 0o600)
        self.assertIsNone(rank["api_payload"])

    def test_publish_remains_blocked_without_request(self):
        with patch.dict(os.environ, {"WP_AUTH_HEADER": "Bearer FAKE_PACKAGE_TEST"}, clear=True):
            session = Mock()
            with self.assertRaises(PublishingDisabledError):
                WordPressClient(session=session).publish(9)
            session.request.assert_not_called()


if __name__ == "__main__":
    unittest.main()
