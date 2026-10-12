from __future__ import annotations

import unittest
import base64
import json
import os
from datetime import date
from unittest.mock import Mock
from unittest.mock import patch

from workflows.analitica.google_sources import (
    GA4Source,
    GSC_SITE_URL,
    GoogleAPIError,
    GoogleReadOnlyTransport,
    SearchConsoleSource,
    VerifiedProperty,
    closed_date_range,
    credentials_from_environment,
)


class FakeTransport:
    def __init__(self, responses):
        self.responses = iter(responses)
        self.calls = []

    def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        value = next(self.responses)
        if isinstance(value, Exception):
            raise value
        return value


class GoogleSourcesTests(unittest.TestCase):
    @patch("workflows.analitica.google_sources.Credentials.from_service_account_info")
    def test_credentials_accept_base64_without_exposing_value(self, factory):
        raw = base64.b64encode(json.dumps({"type": "service_account"}).encode()).decode()
        with patch.dict(os.environ, {"GOOGLE_SERVICE_ACCOUNT_JSON": raw}, clear=True):
            credentials_from_environment()
        self.assertEqual(factory.call_args.args[0], {"type": "service_account"})

    def test_closed_range_ends_two_days_ago(self):
        self.assertEqual(closed_date_range(3, today=date(2026, 10, 12)), ("2026-10-08", "2026-10-10"))

    def test_gsc_uses_final_dimensions_filter_and_pagination(self):
        transport = FakeTransport([
            {"siteEntry": [{"siteUrl": GSC_SITE_URL, "permissionLevel": "siteFullUser"}]},
            {"rows": [{"keys": ["https://blog.alegra.com/mexico/a", "q", "mex", "DESKTOP"]}]},
            {"rows": []},
        ])
        rows = SearchConsoleSource(transport).rows("2026-09-01", "2026-09-28", row_limit=1)
        self.assertEqual(len(rows), 1)
        first_body = transport.calls[1][2]["json_body"]
        second_body = transport.calls[2][2]["json_body"]
        self.assertEqual(first_body["dimensions"], ["page", "query", "country", "device"])
        self.assertEqual(first_body["dataState"], "final")
        self.assertEqual(second_body["startRow"], 1)

    def test_gsc_rejects_unverified_property(self):
        source = SearchConsoleSource(FakeTransport([{"siteEntry": []}]))
        with self.assertRaises(GoogleAPIError):
            source.verify_property()

    def test_ga4_admin_paginates_and_discovers_by_mexico_data(self):
        transport = FakeTransport([
            {"accountSummaries": [{"propertySummaries": [{"property": "properties/1", "displayName": "Global"}]}], "nextPageToken": "next"},
            {"accountSummaries": [{"propertySummaries": [{"property": "properties/2", "displayName": "México"}]}]},
            {"rows": [], "rowCount": 0},
            {"rows": [{"metricValues": [{"value": "12"}]}], "rowCount": 1},
        ])
        selected = GA4Source(transport).discover_mexico_property("2026-09-01", "2026-09-28")
        self.assertEqual(selected.resource_name, "properties/2")
        self.assertEqual(transport.calls[1][2]["params"]["pageToken"], "next")
        body = transport.calls[3][2]["json_body"]
        self.assertEqual(body["dimensionFilter"]["filter"]["stringFilter"]["value"], "/mexico/")

    def test_ga4_selects_available_conversion_metric_and_paginates(self):
        transport = FakeTransport([
            {"metrics": [{"apiName": name} for name in ("sessions", "totalUsers", "screenPageViews", "engagedSessions", "engagementRate", "keyEvents")]},
            {"rows": [{"dimensionValues": [{"value": "/mexico/a"}]}], "rowCount": 2},
            {"rows": [{"dimensionValues": [{"value": "/mexico/b"}]}], "rowCount": 2},
        ])
        rows, metrics = GA4Source(transport).rows(VerifiedProperty("properties/2", "MX"), "a", "b", page_size=1)
        self.assertEqual(len(rows), 2)
        self.assertIn("keyEvents", metrics)
        self.assertEqual(transport.calls[2][2]["json_body"]["offset"], "1")


class TransportTests(unittest.TestCase):
    def test_retries_rate_limit_and_caches(self):
        credentials = Mock(valid=True, token="token-ficticio")
        limited = Mock(status_code=429, headers={"Retry-After": "0"})
        success = Mock(status_code=200, headers={})
        success.json.return_value = {"ok": True}
        session = Mock()
        session.request.side_effect = [limited, success]
        transport = GoogleReadOnlyTransport(credentials, session=session, sleep=Mock())
        self.assertEqual(transport.request("GET", "https://example.test"), {"ok": True})
        self.assertEqual(transport.request("GET", "https://example.test"), {"ok": True})
        self.assertEqual(session.request.call_count, 2)

    def test_error_never_includes_response_body(self):
        credentials = Mock(valid=True, token="token-ficticio")
        response = Mock(status_code=403, headers={}, text="secreto")
        session = Mock()
        session.request.return_value = response
        with self.assertRaisesRegex(GoogleAPIError, "HTTP 403") as raised:
            GoogleReadOnlyTransport(credentials, session=session).request("GET", "https://example.test")
        self.assertNotIn("secreto", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
