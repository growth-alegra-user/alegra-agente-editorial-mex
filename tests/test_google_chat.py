from __future__ import annotations

import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from workflows.reportes.google_chat import GoogleChatNotifier, NotificationError, render_message


WEBHOOK = "https://chat.googleapis.com/v1/spaces/SPACE/messages?key=fixture&token=fixture"


def ready():
    return {"notification_type": "ready", "run_id": "run-fixture", "post_id": 232628,
            "title": "Título <seguro>", "action": "crear draft",
            "edit_url": "https://blog.alegra.com/mexico/wp-admin/post.php?post=232628&action=edit",
            "slug": "titulo-seguro", "editorial_score": "90/100", "rank_math_score": "pendiente",
            "resources": [232625, 232626, 232627], "signals": ["uno", "dos", "tres", "cuatro"],
            "primary_sources": [{"title": "SAT", "url": "https://www.sat.gob.mx/fuente"}],
            "discarded_alternatives": [{"reason": "menor puntuación"}]}


class GoogleChatTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.receipts = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_simulated_webhook_success_payload_timeout_and_duplicate(self):
        session = Mock()
        session.post.return_value = Mock(status_code=200)
        notifier = GoogleChatNotifier(session=session, sleeper=Mock())
        with patch.dict(os.environ, {"GCHAT_WEBHOOK_URL": WEBHOOK}, clear=True):
            first = notifier.send(ready(), self.receipts)
            second = notifier.send(ready(), self.receipts)
        self.assertTrue(first.sent)
        self.assertTrue(second.duplicate)
        session.post.assert_called_once()
        call = session.post.call_args
        self.assertEqual(call.args[0], WEBHOOK)
        self.assertEqual(call.kwargs["timeout"], (3.05, 8.0))
        self.assertFalse(call.kwargs["allow_redirects"])
        self.assertIn("&lt;seguro&gt;", call.kwargs["json"]["text"])
        self.assertNotIn(WEBHOOK, json.dumps(call.kwargs["json"]))
        self.assertNotIn(WEBHOOK, "".join(p.read_text() for p in self.receipts.iterdir()))

    def test_retries_are_bounded_and_failure_can_retry_later(self):
        session = Mock()
        session.post.return_value = Mock(status_code=503, text="respuesta sensible")
        sleeper = Mock()
        with patch.dict(os.environ, {"GCHAT_WEBHOOK_URL": WEBHOOK}, clear=True):
            result = GoogleChatNotifier(session=session, attempts=9, sleeper=sleeper).send(ready(), self.receipts)
        self.assertFalse(result.sent)
        self.assertEqual(result.category, "delivery_failed")
        self.assertEqual(session.post.call_count, 3)
        self.assertEqual(sleeper.call_count, 2)
        self.assertFalse(list(self.receipts.iterdir()))

    def test_only_google_chat_host_is_allowed(self):
        session = Mock()
        with patch.dict(os.environ, {"GCHAT_WEBHOOK_URL": "https://chat.googleapis.com.evil.test/v1/spaces/x"}, clear=True):
            with self.assertRaises(NotificationError):
                GoogleChatNotifier(session=session).send(ready(), self.receipts)
        session.post.assert_not_called()

    def test_review_and_blocked_contracts_do_not_expose_details(self):
        review = {"notification_type": "review", "run_id": "r", "post_id": 7,
                  "pending_validations": ["Rank Math"], "human_review": ["preview"],
                  "edit_url": "https://blog.alegra.com/mexico/wp-admin/post.php?post=7&action=edit"}
        blocked = {"notification_type": "blocked", "run_id": "r2", "post_id": None,
                   "stage": "preflight", "error_category": "configuracion",
                   "human_action": "revisar configuración"}
        self.assertIn("REVISIÓN NECESARIA", render_message(review))
        text = render_message(blocked)
        self.assertIn("EJECUCIÓN BLOQUEADA", text)
        self.assertNotIn("trace", text.casefold())

    def test_invalid_edit_link_is_rejected(self):
        report = ready()
        report["edit_url"] = "https://evil.test/?post=232628"
        with self.assertRaises(NotificationError):
            render_message(report)


if __name__ == "__main__":
    unittest.main()
