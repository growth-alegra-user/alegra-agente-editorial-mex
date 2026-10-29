from copy import deepcopy
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

import requests
import yaml

from tools.rankmath_reader import RankMathReader, unavailable_result
from tools.wordpress_client import INVENTORY_STATUSES, WordPressClientError, WordPressInventoryClient
from workflows.radar.inventory import InventoryCollector, InventoryError, normalize_post
from workflows.radar.editorial_radar import signals, recommend
from workflows.radar.inventory_radar import ROOT, run_inventory_radar


def raw_post(post_id=1, status='publish', **kwargs):
    return {'id': post_id, 'status': status, 'type': 'post', 'slug': 'tema-ficticio-' + str(post_id),
        'title': {'raw': 'Tema ficticio ' + str(post_id)},
        'link': 'https://blog.alegra.com/mexico/tema-ficticio-' + str(post_id) + '/',
        'date_gmt': '2026-01-01T12:00:00', 'modified_gmt': datetime.now(timezone.utc).isoformat(),
        'categories': [1], 'tags': [2], 'featured_media': 3, 'excerpt': {'raw': '<p>Extracto ficticio</p>'}, **kwargs}


def seo(post_id=1, **kwargs):
    return {**unavailable_result(post_id, reason='matched', queried_at=datetime.now(timezone.utc).isoformat()),
            'seo_score': 88, 'focus_keyword': 'tema ficticio ' + str(post_id), 'is_noindex': False, **kwargs}


def snapshot(posts):
    return {'version': 1, 'market': 'mexico', 'complete': True, 'body_downloaded': False,
        'captured_at': datetime.now(timezone.utc).isoformat(), 'posts': posts,
        'counts_by_status': {s: sum(p['status'] == s for p in posts) for s in INVENTORY_STATUSES},
        'rank_math_complete': True, 'publish_blocked': True}


class InventoryClientTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {'WP_AUTH_HEADER': 'Bearer FAKE_INVENTORY_TEST'})
        self.env.start()
        self.session = Mock()
        self.client = WordPressInventoryClient(session=self.session)

    def tearDown(self):
        self.env.stop()

    def response(self, rows, total, pages, status=200):
        response = Mock(status_code=status, headers={'X-WP-Total': str(total), 'X-WP-TotalPages': str(pages)})
        response.json.return_value = rows
        return response

    def test_pagination_counts_projection_and_get_only(self):
        self.session.request.side_effect = [self.response([raw_post(1)], 2, 2), self.response([raw_post(2)], 2, 2)]
        result = self.client.list_posts('publish', per_page=1)
        self.assertEqual(result['total'], 2)
        self.assertEqual([p['id'] for p in result['posts']], [1, 2])
        for call in self.session.request.call_args_list:
            self.assertEqual(call.args[0], 'GET')
            fields = call.kwargs['params']['_fields'].split(',')
            self.assertNotIn('content', fields)
            self.assertNotIn('meta', fields)
            self.assertFalse(call.kwargs['allow_redirects'])

    def test_zero_state_is_a_complete_empty_collection(self):
        self.session.request.return_value = self.response([], 0, 0)
        self.assertEqual(self.client.list_posts('draft')['posts'], [])

    def test_missing_headers_block_inventory(self):
        response = self.response([], 0, 0)
        response.headers = {}
        self.session.request.return_value = response
        with self.assertRaises(WordPressClientError): self.client.list_posts('publish')

    def test_total_drift_blocks_snapshot(self):
        self.session.request.side_effect = [self.response([raw_post(1)], 2, 2), self.response([raw_post(2)], 3, 3)]
        with self.assertRaises(WordPressClientError): self.client.list_posts('publish', per_page=1)

    def test_missing_page_rows_and_duplicate_ids_block(self):
        for rows in ([], [raw_post(1)]):
            self.session.request.side_effect = [self.response([raw_post(1)], 2, 2), self.response(rows, 2, 2)]
            with self.assertRaises(WordPressClientError): self.client.list_posts('publish', per_page=1)

    def test_wrong_status_or_body_returned_blocks(self):
        for row in (raw_post(status='draft'), raw_post(content={'raw': 'No solicitar'})):
            self.session.request.side_effect = None
            self.session.request.return_value = self.response([row], 1, 1)
            with self.assertRaises(WordPressClientError): self.client.list_posts('publish')

    def test_inventory_client_rejects_writes(self):
        with self.assertRaises(WordPressClientError): self.client.create_draft({'title': 'fixture'})
        self.session.request.assert_not_called()

    def test_http_failure_does_not_expose_secret(self):
        self.session.request.side_effect = requests.RequestException('Bearer FAKE_INVENTORY_TEST')
        with self.assertRaises(WordPressClientError) as error: self.client.list_posts('draft')
        self.assertNotIn('FAKE_INVENTORY_TEST', str(error.exception))


class CollectorTests(unittest.TestCase):
    def collector(self, failed_state=None, rank_failure=False):
        client = Mock(base_url='https://blog.alegra.com/mexico')
        def listing(state, **kwargs):
            if state == failed_state: raise WordPressClientError('No mostrar respuesta privada')
            post_id = INVENTORY_STATUSES.index(state) + 1
            return {'posts': [raw_post(post_id, state)], 'total': 1,
                    'queries': [{'endpoint': 'https://blog.alegra.com/mexico/wp-json/wp/v2/posts', 'status': state, 'page': 1, 'http_status': 200}]}
        client.list_posts.side_effect = listing
        reader = Mock()
        reader.read_many.return_value = {'complete': True, 'results': {i: seo(i) for i in range(1, 5)}, 'queries': [], 'reason': 'complete'}
        if rank_failure: reader.read_many.side_effect = RuntimeError('Error externo')
        self.client, self.reader = client, reader
        return InventoryCollector(client_factory=Mock(return_value=client), rank_reader_factory=Mock(return_value=reader))

    def test_all_four_states_normalized_and_rank_joined(self):
        result = self.collector().collect()
        self.assertTrue(result['complete'])
        self.assertEqual(result['counts_by_status'], {s: 1 for s in INVENTORY_STATUSES})
        self.assertEqual(self.client.list_posts.call_count, 4)
        self.reader.read_many.assert_called_once_with({1, 2, 3, 4})
        self.assertEqual(result['posts'][0]['primary_keyword'], 'tema ficticio 1')
        self.assertEqual(result['posts'][0]['seo_score'], 88)
        self.assertFalse(result['body_downloaded'])
        self.assertTrue(all('content' not in post for post in result['posts']))

    def test_inventory_failure_discards_partials_and_blocks_radar(self):
        result = self.collector(failed_state='pending').collect()
        self.assertFalse(result['complete'])
        self.assertEqual(result['posts'], [])
        self.reader.read_many.assert_not_called()
        with self.assertRaises(InventoryError): recommend(result, {'topics': []})
        self.assertNotIn('No mostrar', json.dumps(result))

    def test_rank_unavailable_is_optional_and_not_invented(self):
        result = self.collector(rank_failure=True).collect()
        self.assertTrue(result['complete'])
        self.assertFalse(result['rank_math_complete'])
        self.assertTrue(all(p['seo_score'] == 'no disponible' and p['primary_keyword'] is None for p in result['posts']))

    def test_normalization_uses_exact_id_and_first_focus_keyword(self):
        post = normalize_post(raw_post(), seo(focus_keyword='principal, secundaria'))
        self.assertEqual(post.primary_keyword, 'principal')
        self.assertEqual(post.excerpt, 'Extracto ficticio')
        self.assertEqual(post.categories, [1])
        self.assertTrue(post.modified_at.endswith('+00:00'))
        self.assertEqual(normalize_post(raw_post(), seo(2)).seo_score, 'no disponible')
        self.assertEqual(normalize_post(raw_post(), seo(True)).seo_score, 'no disponible')

    def test_draft_publication_date_can_be_null(self):
        self.assertIsNone(normalize_post(raw_post(status='draft', date_gmt=None), seo()).published_at)

    def test_other_market_is_rejected(self):
        with self.assertRaises(InventoryError): normalize_post(raw_post(link='https://blog.alegra.com/colombia/tema/'), seo())

    @unittest.skipIf(
        os.name == 'nt',
        'Windows no aplica permisos POSIX: la privacidad del directorio de salida '
        'se verifica en el servidor Linux donde corre el agente.',
    )
    def test_output_local_private_and_no_radar_on_failure(self):
        policy = yaml.safe_load((ROOT / 'config/editorial-policy.yaml').read_text())
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / 'run'
            summary = run_inventory_radar(folder, {'topics': []}, policy, collector=self.collector(failed_state='draft'))
            self.assertEqual(summary['state'], 'INVENTORY_FAILED')
            result = json.loads((folder / 'radar.json').read_text())
            self.assertEqual(result['recommendations'], [])
            self.assertTrue((folder / 'report.md').exists())
            self.assertEqual((folder / 'snapshot.json').stat().st_mode & 0o777, 0o600)

    def test_repository_output_must_be_ignored_artifacts(self):
        policy = yaml.safe_load((ROOT / 'config/editorial-policy.yaml').read_text())
        with self.assertRaises(InventoryError):
            run_inventory_radar(ROOT / 'private-test-data', {'topics': []}, policy, collector=self.collector())
        self.client.list_posts.assert_not_called()


class RadarTests(unittest.TestCase):
    def post(self, post_id=1, **kwargs):
        return {**normalize_post(raw_post(post_id), seo(post_id)).__dict__, **kwargs}

    def topic(self, **kwargs):
        return {'title': 'Tema entregado ficticio', 'primary_keyword': 'consulta nueva ficticia',
                'intent': 'resolver consulta nueva ficticia', 'evidence': 'Insumo ficticio de prueba',
                'urgency': 2, 'impact': 3, 'effort': 2, **kwargs}

    def test_overlap_signals_are_never_definitive_cannibalization(self):
        left = self.post(1, title='Cómo ordenar caja de una pyme', slug='caja', primary_keyword='caja pyme')
        right = self.post(2, title='Como ordenar caja de una pyme', slug='caja', primary_keyword='caja pyme')
        found = signals(snapshot([left, right]))
        self.assertTrue({'duplicate_slug', 'repeated_primary_keyword', 'similar_titles', 'potential_duplicate_intent'} <= {f['kind'] for f in found})
        self.assertTrue(all(f['classification'] == 'review_signal' and not f['confirmed_cannibalization'] for f in found))

    def test_all_metadata_opportunities(self):
        old = (datetime.now(timezone.utc) - timedelta(days=200)).isoformat()
        post = self.post(modified_at=old, seo_score=75, primary_keyword=None, featured_media=0)
        found = signals(snapshot([post]))
        self.assertEqual({f['kind'] for f in found}, {'stale_content', 'low_seo_score', 'keyword_unavailable', 'missing_featured_media'})
        result = recommend(snapshot([post]), {'topics': []}, findings=found)
        self.assertEqual(result[0]['action'], 'optimize')
        self.assertEqual(result[0]['post_id'], 1)
        self.assertFalse(result[0]['authorized_to_write'])

    def test_unavailable_score_is_not_low_score(self):
        found = signals(snapshot([self.post(seo_score='no disponible')]))
        self.assertNotIn('low_seo_score', {f['kind'] for f in found})

    def test_empty_queue_does_not_invent_new_articles(self):
        self.assertEqual(recommend(snapshot([]), {'topics': []}), [])

    def test_product_normative_and_seo_inputs_can_recommend_new_and_optimize(self):
        inventory = snapshot([self.post(title='Caso conocido', primary_keyword='consulta existente')])
        queue = {'topics': [self.topic()], 'regulatory_changes': [self.topic(title='Cambio ficticio entregado', primary_keyword='consulta existente')],
                 'seo_opportunities': [self.topic(title='Oportunidad ficticia', post_id=1)]}
        result = recommend(inventory, queue)
        self.assertEqual({r['action'] for r in result}, {'new_article', 'optimize'})
        self.assertTrue(all(r['post_id'] == 1 for r in result if r['action'] == 'optimize'))
        self.assertTrue(any(r.get('additional_evidence') for r in result))

    def test_unknown_optimization_target_rejected(self):
        with self.assertRaises(InventoryError):
            recommend(snapshot([]), {'topics': [self.topic(post_id=99)]})

    def test_expired_and_count_mismatch_block_recommendations(self):
        for change in ({'captured_at': '2020-01-01T00:00:00+00:00'}, {'counts_by_status': {s: 9 for s in INVENTORY_STATUSES}}):
            invalid = {**snapshot([]), **change}
            with self.assertRaises(InventoryError): recommend(invalid, {'topics': []})

    def test_editable_queue_empty_and_combined_sources_configured_only(self):
        queue = yaml.safe_load((ROOT / 'config/product-topics.yaml').read_text())
        self.assertEqual(queue, {'topics': [], 'regulatory_changes': [], 'seo_opportunities': []})
        sources = yaml.safe_load((ROOT / 'config/radar-sources.yaml').read_text())
        self.assertEqual(sources['mode'], 'configured_only')
        self.assertEqual(len(sources['sources']), 8)
        self.assertTrue({'Google Search Console', 'Google Analytics 4'} <=
                        {source['name'] for source in sources['sources']})


class BulkRankMathTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {'WP_AUTH_HEADER': 'Bearer FAKE_BULK_TEST'})
        self.env.start()
        self.session = Mock()
        self.reader = RankMathReader(session=self.session, per_page=1)

    def tearDown(self): self.env.stop()

    def responses(self, payloads):
        replies = []
        for payload in payloads:
            response = Mock(status_code=200)
            response.json.return_value = payload
            replies.append(response)
        self.session.request.side_effect = replies

    def test_bulk_paginates_and_matches_exact_ids_without_post_bodies(self):
        self.responses([{'posts': [{'post_id': 1, 'seo_score': 80, 'focus_keyword': 'alfa', 'is_noindex': False}], 'pages': 2},
                        {'posts': [{'post_id': 2, 'seo_score': 70}], 'pages': 2}])
        result = self.reader.read_many({1, 2, 3})
        self.assertTrue(result['complete'])
        self.assertEqual(result['results'][1]['focus_keyword'], 'alfa')
        self.assertEqual(result['results'][2]['seo_score'], 70)
        self.assertEqual(result['results'][3]['seo_score'], 'no disponible')
        for call in self.session.request.call_args_list:
            self.assertEqual(call.args[0], 'GET')
            self.assertTrue(call.args[1].endswith('/rankmath/v1/links/posts'))

    def test_bulk_failure_distinguishes_unknown_from_absence(self):
        self.session.request.side_effect = requests.RequestException('Bearer FAKE_BULK_TEST')
        result = self.reader.read_many({1})
        self.assertFalse(result['complete'])
        self.assertEqual(result['results'][1]['reason'], 'read_failed')
        self.assertNotIn('FAKE_BULK_TEST', json.dumps(result))

    def test_bulk_empty_targets_need_no_request(self):
        self.assertTrue(self.reader.read_many(set())['complete'])
        self.session.request.assert_not_called()

    def test_bulk_duplicate_match_is_unavailable(self):
        self.responses([{'posts': [{'post_id': 1, 'seo_score': 80}], 'pages': 2},
                        {'posts': [{'post_id': 1, 'seo_score': 90}], 'pages': 2}])
        result = self.reader.read_many({1})
        self.assertEqual(result['results'][1]['seo_score'], 'no disponible')
        self.assertEqual(result['results'][1]['reason'], 'ambiguous_match')
