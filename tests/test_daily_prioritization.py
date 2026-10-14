from __future__ import annotations

from contextlib import redirect_stdout
from copy import deepcopy
from io import StringIO
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from tools import daily_editorial_engine
from tools.wordpress_client import PublishingDisabledError, WordPressClient
from workflows.analitica.google_sources import GoogleConfigurationError
from workflows.produccion.editorial_pipeline import PipelineError
from workflows.radar.daily_prioritization import _hard_blocks, markdown_report, prioritize_daily, write_outputs


ROOT = Path(__file__).resolve().parents[1]


class DailyPrioritizationTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((ROOT / "tests/fixtures/daily_prioritization.json").read_text(encoding="utf-8"))

    def test_selects_exactly_one_update_with_score_evidence_and_brief(self):
        result = prioritize_daily(self.data)
        self.assertEqual(result["selected_action"], "update")
        self.assertEqual(result["winner"]["post_id"], 11)
        self.assertGreater(result["score"], 0)
        self.assertTrue(result["evidence_used"])
        self.assertIn("Alegra POS", result["brief"]["product_connection"])
        self.assertTrue(result["brief"]["lead_magnet_or_tool"])
        self.assertFalse(result["write_authorized"])
        self.assertTrue(result["publish_blocked"])

    def test_tie_is_deterministic(self):
        data = deepcopy(self.data)
        data["inventory"]["posts"] = []
        data["gsc_current"] = [{"keys": ["https://blog.alegra.com/mexico/x/", "base", "mex", "DESKTOP"], "impressions": 1}]
        data["gsc_previous"] = deepcopy(data["gsc_current"])
        common = {"intent": "resolver", "evidence": "fixture", "urgency": 2, "impact": 2,
                  "effort": 1, "sector": "servicios", "funnel": "TOFU",
                  "primary_sources": ["GSC:fixture"]}
        data["priorities"]["topics"] = [
            {**common, "title": "Zulu", "primary_keyword": "zulu"},
            {**common, "title": "Alfa", "primary_keyword": "alfa"},
        ]
        first = prioritize_daily(data)
        second = prioritize_daily(deepcopy(data))
        self.assertEqual(first, second)
        self.assertEqual(first["winner"]["intent"], "alfa")

    def test_missing_data_skips_and_lists_all_gaps(self):
        result = prioritize_daily({})
        self.assertEqual(result["selected_action"], "skip")
        self.assertIsNone(result["brief"])
        self.assertGreaterEqual(len(result["insufficient_data"]), 5)

    def test_cannibalization_selects_one_canonical_url_with_justification(self):
        result = prioritize_daily(self.data)
        signals = [item for item in result["winner"]["signals"] if item["kind"] == "cannibalization"]
        self.assertEqual(len(signals), 1)
        self.assertEqual(len(signals[0]["competing_urls"]), 2)
        self.assertTrue(signals[0]["resolved"])
        self.assertEqual(signals[0]["treatment"], "diferenciar la URL de costos y enlazarla al owner")
        self.assertEqual(result["winner"]["url"], "https://blog.alegra.com/mexico/control-inventarios-restaurantes/")

    def test_funnel_balance_prefers_monthly_deficit(self):
        result = prioritize_daily(self.data)
        self.assertEqual(result["winner"]["funnel"], "MOFU")
        self.assertEqual(result["winner"]["balance"]["preferred_next"], "MOFU")
        self.assertEqual(result["winner"]["balance"]["target"], {"TOFU": .4, "MOFU": .4, "LEAD_MAGNET": .2})

    def test_new_demand_can_select_create_and_recommends_tool(self):
        data = deepcopy(self.data)
        data["priorities"]["topics"] = [{"title": "Flujo de caja para clínicas", "primary_keyword": "flujo de caja clinica",
            "intent": "controlar liquidez", "evidence": "Demanda ficticia validada", "urgency": 3, "impact": 3,
            "effort": 1, "sector": "salud", "funnel": "LEAD_MAGNET", "product": "Alegra Contabilidad",
            "primary_sources": ["GSC:fixture"]}]
        data["inventory"]["posts"] = []
        result = prioritize_daily(data)
        self.assertEqual(result["selected_action"], "create")
        self.assertIn("Calculadora", result["brief"]["lead_magnet_or_tool"])

    def test_applies_50_30_20_mix_and_registers_historical_sources(self):
        result = prioritize_daily(self.data)
        self.assertEqual(result["winner"]["work_type"], "cluster_consolidation")
        self.assertEqual(result["mix_45_days"]["target"], {
            "optimization": .5, "cluster_consolidation": .3, "new_content": .2})
        self.assertEqual(result["mix_45_days"]["preferred_next"], "cluster_consolidation")
        self.assertEqual(len(result["historical_sources"]), 4)
        self.assertTrue(all(source["sha256"] for source in result["historical_sources"]))
        self.assertEqual(result["max_drafts_per_run"], 1)

    def test_unresolved_cannibalization_is_a_hard_block(self):
        data = deepcopy(self.data)
        data.pop("intent_resolutions")
        result = prioritize_daily(data)
        self.assertNotEqual(result.get("winner", {}).get("post_id") if result.get("winner") else None, 11)
        blocked = [item for item in result["discarded_alternatives"] if item.get("post_id") == 11]
        self.assertTrue(blocked)
        self.assertIn("unresolved_cannibalization", blocked[0]["reason"])

    def test_publish_attempt_is_blocked_without_write(self):
        data = deepcopy(self.data)
        data["requested_operation"] = "publish"
        result = prioritize_daily(data)
        self.assertEqual(result["selected_action"], "skip")
        self.assertIn("publish_attempt", result["hard_blocks"])
        self.assertFalse(result["write_authorized"])
        self.assertTrue(result["publish_blocked"])

    def test_all_five_policy_blocks_are_enforced(self):
        item = {"signals": [], "unresolved_cannibalization": True,
                "duplicate_search_intent": True, "direct_mutation_required": True,
                "requested_operation": "publish"}
        self.assertEqual(set(_hard_blocks(item)), {
            "missing_primary_sources", "unresolved_cannibalization",
            "duplicate_search_intent", "direct_mutation_of_published_post",
            "publish_attempt",
        })

    def test_outputs_are_structured_and_markdown_is_readable(self):
        result = prioritize_daily(self.data)
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder) / "daily"
            write_outputs(output, result)
            stored = json.loads((output / "decision.json").read_text())
            report = (output / "report.md").read_text()
        self.assertEqual(stored["selected_action"], result["selected_action"])
        self.assertEqual(report, markdown_report(result))
        self.assertIn("## Alternativas descartadas", report)
        self.assertIn("## Brief editorial", report)

    def test_publish_remains_locally_blocked(self):
        with patch.dict(os.environ, {"WP_AUTH_HEADER": "Bearer FAKE_DAILY_TEST"}, clear=True):
            session = Mock()
            with self.assertRaises(PublishingDisabledError):
                WordPressClient(session=session).publish(11)
            session.request.assert_not_called()

    def test_possible_secret_is_rejected_before_output(self):
        data = deepcopy(self.data)
        data["priorities"]["topics"][0]["access_token"] = "fixture-sensitive-value"
        with self.assertRaises(PipelineError):
            prioritize_daily(data)

    def test_cli_reports_google_configuration_blocker_without_details(self):
        output = StringIO()
        with patch.object(
            daily_editorial_engine,
            "collect_inputs",
            side_effect=GoogleConfigurationError("sensitive fixture detail"),
        ), patch("sys.argv", ["daily_editorial_engine"]), redirect_stdout(output):
            exit_code = daily_editorial_engine.main()
        result = json.loads(output.getvalue())
        self.assertEqual(exit_code, 2)
        self.assertEqual(result["reason_code"], "google_credentials_invalid")
        self.assertNotIn("sensitive fixture detail", output.getvalue())
        self.assertTrue(result["publish_blocked"])


if __name__ == "__main__":
    unittest.main()
