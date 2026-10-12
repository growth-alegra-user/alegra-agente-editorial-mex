from __future__ import annotations

import os
import unittest
from unittest.mock import Mock, patch

from tools.wordpress_client import (
    AuthenticationRequiredError,
    DraftRequiredError,
    INVENTORY_STATUSES,
    PublishingDisabledError,
    WordPressClient,
    WordPressClientError,
)


class WordPressClientTests(unittest.TestCase):
    def setUp(self) -> None:
        self.auth = "Bearer valor-super-secreto"
        self.environment = patch.dict(os.environ, {"WP_AUTH_HEADER": self.auth}, clear=True)
        self.environment.start()

    def tearDown(self) -> None:
        self.environment.stop()

    def _client_with_response(self, status: int, payload: dict) -> tuple[WordPressClient, Mock]:
        response = Mock(status_code=status)
        response.json.return_value = payload
        session = Mock()
        session.request.return_value = response
        return WordPressClient(session=session), session

    def test_missing_authentication(self) -> None:
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(AuthenticationRequiredError):
                WordPressClient()

    def test_whoami_success(self) -> None:
        client, session = self._client_with_response(
            200,
            {"id": 7, "name": "Editora", "slug": "editora", "roles": ["editor"]},
        )
        self.assertEqual(client.whoami()["id"], 7)
        request = session.request.call_args
        self.assertEqual(request.args[:2], ("GET", "https://blog.alegra.com/mexico/wp-json/wp/v2/users/me"))
        self.assertEqual(request.kwargs["timeout"], 30)

    def test_create_draft_always_forces_draft_status(self) -> None:
        client, session = self._client_with_response(201, {"id": 12, "status": "draft"})
        client.create_draft({"title": "Prueba", "status": "publish"})
        self.assertEqual(session.request.call_args.kwargs["json"]["status"], "draft")

    def test_update_draft_rejects_published_content(self) -> None:
        client, session = self._client_with_response(200, {"id": 12, "status": "publish"})
        with self.assertRaises(DraftRequiredError):
            client.update_draft(12, {"title": "No debe cambiar"})
        self.assertEqual(session.request.call_count, 1)

    def test_publish_remains_blocked(self) -> None:
        client, session = self._client_with_response(200, {})
        with self.assertRaises(PublishingDisabledError):
            client.publish(12)
        session.request.assert_not_called()

    def test_inventory_uses_get_and_paginates(self) -> None:
        session = Mock()
        responses = []
        for index, status in enumerate(INVENTORY_STATUSES, start=1):
            response = Mock(status_code=200, headers={"X-WP-Total": "1", "X-WP-TotalPages": "1"})
            response.json.return_value = [{"id": index, "status": status}]
            responses.append(response)
        session.request.side_effect = responses
        posts = WordPressClient(session=session).inventory(per_page=2)
        self.assertEqual(len(posts), len(INVENTORY_STATUSES))
        self.assertTrue(all(call.args[0] == "GET" for call in session.request.call_args_list))

    def test_errors_do_not_leak_auth_header(self) -> None:
        client, _ = self._client_with_response(401, {"message": self.auth})
        with self.assertRaises(WordPressClientError) as raised:
            client.whoami()
        self.assertNotIn(self.auth, str(raised.exception))


if __name__ == "__main__":
    unittest.main()
