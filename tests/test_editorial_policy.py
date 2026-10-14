from __future__ import annotations

from copy import deepcopy
import unittest

from workflows.editorial_policy import EditorialPolicyError, load_decision_policy, validate_decision_policy


class EditorialDecisionPolicyTests(unittest.TestCase):
    def test_operational_policy_has_required_governance_sources_and_mix(self):
        policy = load_decision_policy()
        self.assertFalse(policy["governance"]["publish_allowed"])
        self.assertFalse(policy["governance"]["direct_update_published_allowed"])
        self.assertEqual(policy["governance"]["max_drafts_per_run"], 1)
        self.assertEqual(sum(policy["mix_next_45_days"][name] for name in
                             ("optimization", "cluster_consolidation", "new_content")), 1)
        self.assertEqual(len(policy["source_documents"]), 4)

    def test_invalid_publish_or_draft_limits_fail_closed(self):
        policy = load_decision_policy()
        for field, value in (("publish_allowed", True), ("max_drafts_per_run", 2)):
            invalid = deepcopy(policy)
            invalid["governance"][field] = value
            with self.subTest(field=field), self.assertRaises(EditorialPolicyError):
                validate_decision_policy(invalid)


if __name__ == "__main__":
    unittest.main()
