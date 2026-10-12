import json
import os
import unittest
from unittest.mock import Mock, patch

import requests

from tools.rankmath_reader import ENDPOINT, SOURCE, RankMathReader, RankMathReaderError, _ReadOnlyTransport


class RankMathReaderTests(unittest.TestCase):
    def setUp(self):
        self.auth = 'Bearer ' + 'FAKE_READER_TEST_VALUE'
        self.env = patch.dict(os.environ, {'WP_AUTH_HEADER': self.auth})
        self.env.start()
        self.session = Mock()

    def tearDown(self):
        self.env.stop()

    def reader(self, payloads, **kwargs):
        responses = []
        for payload in payloads:
            response = Mock(status_code=200)
            response.json.return_value = payload
            responses.append(response)
        self.session.request.side_effect = responses
        return RankMathReader(session=self.session, **kwargs)

    def row(self, **kwargs):
        return {'post_id': 42, 'seo_score': 88, **kwargs}

    def assert_get_only(self):
        for call in self.session.request.call_args_list:
            self.assertEqual(call.args[0], 'GET')
            self.assertFalse(call.kwargs['allow_redirects'])
            self.assertTrue(call.args[1].startswith('https://blog.alegra.com/mexico/wp-json/'))

    def test_exact_match_rejects_higher_score_from_other_post(self):
        reader = self.reader([{'posts': [self.row(post_id=43, seo_score=99), self.row()]}])
        result = reader.read(42, search='fixture')
        self.assertEqual(result['seo_score'], 88)
        self.assertEqual(result['post_id'], 42)
        self.assertEqual(result['endpoint'], ENDPOINT)
        self.assertIsNotNone(result['queried_at'])
        self.assert_get_only()

    def test_no_exact_match_returns_unavailable(self):
        reader = self.reader([{'posts': [self.row(post_id=43)], 'pages': 1}] * 2)
        self.assertEqual(reader.read(42, search='fixture')['seo_score'], 'no disponible')
        self.assert_get_only()

    def test_pagination_finds_exact_post_on_later_page(self):
        reader = self.reader([{'posts': [self.row(post_id=43)], 'pages': 2},
                              {'posts': [self.row()], 'pages': 2}], per_page=1)
        result = reader.read(42, search='fixture')
        self.assertEqual(result['seo_score'], 88)
        self.assertEqual([c.kwargs['params']['page'] for c in self.session.request.call_args_list], [1, 2])
        self.assertEqual([q['page'] for q in result['queries']], [1, 2])
        self.assert_get_only()

    def test_invalid_scores_never_converted_or_estimated(self):
        for value in (-1, 101, 88.0, '88', True, None, float('nan')):
            with self.subTest(value=value):
                reader = self.reader([{'posts': [self.row(seo_score=value)]}])
                result = reader.read(42, search='fixture')
                self.assertEqual(result['seo_score'], 'no disponible')
                self.assertEqual(result['reason'], 'invalid_score')

    def test_score_boundaries_are_valid_integers(self):
        for score in (0, 100):
            reader = self.reader([{'posts': [self.row(seo_score=score)]}])
            self.assertEqual(reader.read(42, search='fixture')['seo_score'], score)

    def test_empty_response_returns_unavailable(self):
        reader = self.reader([{'posts': [], 'pages': 0}] * 2)
        self.assertEqual(reader.read(42, search='fixture')['seo_score'], 'no disponible')

    def test_focus_keyword_is_returned_when_available(self):
        reader = self.reader([{'posts': [self.row(focus_keyword='keyword ficticia')]}])
        self.assertEqual(reader.read(42, search='fixture')['focus_keyword'], 'keyword ficticia')

    def test_is_noindex_preserves_false_and_true(self):
        for value in (False, True):
            reader = self.reader([{'posts': [self.row(is_noindex=value)]}])
            self.assertIs(reader.read(42, search='fixture')['is_noindex'], value)

    def test_missing_optional_fields_do_not_fabricate_values(self):
        reader = self.reader([{'posts': [self.row()]}])
        result = reader.read(42, search='fixture')
        self.assertIsNone(result['focus_keyword'])
        self.assertIsNone(result['is_noindex'])

    def test_errors_and_provenance_never_include_credentials(self):
        reader = RankMathReader(session=self.session)
        self.session.request.side_effect = requests.RequestException(self.auth)
        result = reader.read(42, search='fixture')
        self.assertEqual(result['reason'], 'read_failed')
        self.assertNotIn(self.auth, json.dumps(result))
        self.assertNotIn('Authorization', json.dumps(result))
        self.assert_get_only()

    def test_response_credentials_are_not_returned_as_keyword(self):
        reader = self.reader([{'posts': [self.row(focus_keyword=self.auth)]}])
        result = reader.read(42, search='fixture')
        self.assertIsNone(result['focus_keyword'])
        self.assertNotIn(self.auth, json.dumps(result))

    def test_gets_title_hint_and_still_verifies_id(self):
        reader = self.reader([{'id': 42, 'title': {'raw': 'Título ficticio'}},
                              {'posts': [self.row()]}])
        result = reader.read(42)
        self.assertEqual(result['seo_score'], 88)
        self.assertEqual(self.session.request.call_args.kwargs['params']['search'], 'Título ficticio')
        self.assertNotIn('Título ficticio', json.dumps(result['queries']))
        self.assert_get_only()

    def test_search_miss_falls_back_to_collection(self):
        reader = self.reader([{'posts': []}, {'posts': [self.row()]}])
        self.assertEqual(reader.read(42, search='título obsoleto')['seo_score'], 88)
        self.assertNotIn('search', self.session.request.call_args.kwargs['params'])

    def test_string_post_id_matches_without_accepting_boolean(self):
        reader = self.reader([{'posts': [self.row(post_id='42')]}])
        self.assertEqual(reader.read(42, search='fixture')['seo_score'], 88)
        self.assertFalse(reader._id_matches(True, 1))
        self.assertFalse(reader._id_matches(42.0, 42))

    def test_repeated_page_stops_and_marks_limit(self):
        page = {'posts': [self.row(post_id=43)], 'pages': 100}
        reader = self.reader([page] * 4, per_page=1)
        result = reader.read(42, search='fixture')
        self.assertEqual(result['reason'], 'pagination_limit')
        self.assertEqual(self.session.request.call_count, 4)

    def test_duplicate_exact_rows_are_ambiguous(self):
        reader = self.reader([{'posts': [self.row(), self.row(seo_score=99)]}])
        result = reader.read(42, search='fixture')
        self.assertEqual(result['reason'], 'ambiguous_match')
        self.assertEqual(result['seo_score'], 'no disponible')

    def test_transport_rejects_writes_before_any_request(self):
        transport = _ReadOnlyTransport(session=self.session)
        with self.assertRaises(RankMathReaderError):
            transport._request('POST', SOURCE)
        self.session.request.assert_not_called()

    def test_invalid_target_and_source_rejected_without_remote_data(self):
        reader = RankMathReader(session=self.session)
        for post_id in (True, 0, '42'):
            with self.assertRaises(RankMathReaderError):
                reader.read(post_id)
        with self.assertRaises(RankMathReaderError) as raised:
            RankMathReader(endpoint=self.auth, session=self.session)
        self.assertNotIn(self.auth, str(raised.exception))
        self.session.request.assert_not_called()
