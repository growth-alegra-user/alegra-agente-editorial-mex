from copy import deepcopy
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock, patch

from editorial_fixtures import fixture
from tools.wordpress_client import PublishingDisabledError
from workflows.produccion.editorial_contract import BundleProducer, AutonomousProducer
from workflows.produccion.editorial_pipeline import EditorialPipeline, OfflineProbe, PipelineError, paragraph_patch
from tools.rankmath_reader import publish_score_ready, unavailable_result, ENDPOINT
from workflows.produccion.editorial_validation import PublicProbe, safe_url
from workflows.radar.topic_selector import select_topic

ROOT = Path(__file__).resolve().parents[1]


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.directory = Path(self.tmp.name)
        self.topic, self.manifest, self.inventory, self.evidence = fixture(self.directory)
        self.factory = Mock(side_effect=AssertionError('No acceder a WP'))
        self.pipeline = EditorialPipeline(client_factory=self.factory)

    def tearDown(self):
        self.tmp.cleanup()

    def run_pipeline(self, **kwargs):
        options = dict(topics=[self.topic], inventory=self.inventory, producer=BundleProducer(self.manifest),
                       asset_root=self.directory, run_dir=self.directory / 'run', probe=OfflineProbe(self.evidence))
        options.update(kwargs)
        return self.pipeline.run(**options)

    def failed(self, name, **kwargs):
        result = self.run_pipeline(**kwargs)
        self.assertEqual(result['state'], 'STOPPED_BEFORE_WRITE', result)
        self.assertTrue(any(v['name'] == name and not v['passed'] for v in result['validations']), result)
        self.factory.assert_not_called()
        return result

    def test_dry_run_offline_no_credentials_or_network(self):
        rank_factory = Mock(side_effect=AssertionError('Rank Math prohibido en dry-run'))
        self.pipeline.rank_math_reader_factory = rank_factory
        with patch.dict(os.environ, {}, clear=True), patch('requests.sessions.Session.request', side_effect=AssertionError('red prohibida')):
            result = self.run_pipeline()
        self.assertEqual(result['state'], 'DRY_RUN_VALIDATED', result)
        self.assertEqual(result['rank_math_score'], 'no disponible')
        self.assertEqual(result['write_attempts'], 0)
        self.assertIsNone(result['post_id'])
        self.assertTrue((self.directory / 'run/manifest.json').exists())
        self.factory.assert_not_called()
        rank_factory.assert_not_called()

    def test_publish_blocked_before_any_provider_or_client(self):
        producer = Mock()
        rank_factory = Mock()
        self.pipeline.rank_math_reader_factory = rank_factory
        with self.assertRaises(PublishingDisabledError):
            self.run_pipeline(mode='publish', producer=producer)
        producer.prepare.assert_not_called()
        self.factory.assert_not_called()
        rank_factory.assert_not_called()
        self.assertFalse((self.directory / 'run').exists())

    def test_url_rejects_year_encoded_year_and_invalid_host(self):
        for url in ('https://blog.alegra.com/mexico/alfa-2026/', 'https://blog.alegra.com/mexico/%32%30%32%36/',
                    'https://blog.alegra.com.evil.test/mexico/alfa/', 'https://blog.alegra.com:bad/mexico/alfa/',
                    'https://blog.alegra.com/mexico/../otro/'):
            with self.subTest(url=url):
                self.assertFalse(safe_url(url, ['blog.alegra.com'], '/mexico/'))
        self.manifest['url'] += '2026'
        self.failed('url')

    def test_missing_image_file(self):
        (self.directory / 'cover.png').unlink()
        self.failed('cover')

    def test_infographic_wrong_size(self):
        self.manifest['visuals']['infographic']['path'] = 'cover.png'
        self.failed('infographic')

    def test_asset_needs_functional_result_not_only_200(self):
        self.evidence[self.manifest['value_asset']['url']]['functional'] = False
        self.failed('value_asset')

    def test_broken_internal_link(self):
        self.evidence[self.manifest['internal_links'][0]['url']]['active'] = False
        self.failed('internal_links')

    def test_stuffing_rejected(self):
        self.manifest['content'] += '<p>' + ('tema ficticio alfa ' * 40) + '</p>'
        self.failed('keyword_naturalness')

    def test_duplicate_content_different_keyword(self):
        self.inventory['posts'] = [dict(id=14, primary_keyword='otro tema', intent='otro laboratorio',
                                        url='https://blog.alegra.com/mexico/otro/', content=self.manifest['content'])]
        self.failed('duplicate_content')

    def test_same_intent_requires_explicit_post(self):
        self.inventory['posts'] = [dict(id=14, primary_keyword='otro tema', intent=self.topic['intent'],
                                        url='https://blog.alegra.com/mexico/otro/', content='Otro cuerpo')]
        self.assertEqual(select_topic([self.topic], self.inventory['posts']).action, 'review')
        self.failed('cannibalization')

    def test_inventory_incomplete(self):
        self.inventory['complete'] = False
        self.failed('inventory')

    def test_rank_math_cannot_be_supplied_by_manifest(self):
        self.manifest['seo']['actual_score'] = 99
        self.failed('schema')

    def test_execution_id_never_reused(self):
        self.run_pipeline()
        with self.assertRaises(PipelineError):
            self.run_pipeline()

    def test_synthetic_draft_never_reaches_client(self):
        result = self.run_pipeline(mode='draft')
        self.assertEqual(result['state'], 'STOPPED_BEFORE_WRITE')
        self.factory.assert_not_called()

    def test_input_secret_not_saved_or_reported(self):
        value = 'Bearer ' + 'SENSITIVE_FIXTURE'
        self.manifest['content'] += value
        with patch.dict(os.environ, {'WP_AUTH_HEADER': value}):
            result = self.run_pipeline()
        self.assertEqual(result['state'], 'STOPPED_BEFORE_WRITE')
        for p in (self.directory / 'run').glob('*.json'):
            self.assertNotIn(value, p.read_text())
        self.assertFalse((self.directory / 'run/manifest.json').exists())

    def test_selection_priority_and_exact_optimization(self):
        higher = dict(self.topic, primary_keyword='tema zeta', intent='laboratorio zeta', impact=3)
        self.assertEqual(select_topic([self.topic, higher], []).topic, higher)
        post = dict(id=42, primary_keyword=self.topic['primary_keyword'], intent=self.topic['intent'])
        self.assertEqual(select_topic([self.topic], [post], 42).action, 'optimize')
        with self.assertRaises(ValueError):
            select_topic([self.topic], [post], 43)

    def test_patch_preserves_unknown_blocks_and_rejects_scope_expansion(self):
        raw = '<!-- wp:paragraph --><p>Texto alfa</p><!-- /wp:paragraph --><!-- wp:plugin/desconocido -->protegido<!-- /wp:plugin/desconocido -->'
        result = paragraph_patch(raw, [{'before': 'Texto alfa', 'after': 'Texto beta'}])
        self.assertEqual(result, raw.replace('Texto alfa', 'Texto beta'))
        for before, after in [('protegido', 'cambio'), ('Texto alfa', '<script>'), ('no existe', 'cambio')]:
            with self.assertRaises(PipelineError):
                paragraph_patch(raw, [{'before': before, 'after': after}])

    def test_score_real_only_configured_field(self):
        for score in ('no disponible', '89', 89.0, True, -1, 101, 75):
            self.assertFalse(publish_score_ready(score))
        self.assertTrue(publish_score_ready(76))
        self.assertFalse(publish_score_ready(75, target=1))

    def test_public_probe_rejects_redirect_and_no_smoke_adapter(self):
        probe = PublicProbe(['blog.alegra.com'])
        probe.session = Mock()
        probe.session.get.return_value = Mock(status_code=301, content=b'body')
        self.assertFalse(probe.check(self.manifest['url']))
        self.assertFalse(probe.functional(self.manifest['value_asset']))
        self.assertFalse(probe.session.get.call_args.kwargs['allow_redirects'])

    def test_autonomous_producer_runs_stages_with_full_skill_context(self):
        research, write, enrich, audit = (Mock() for _ in range(4))
        audit.return_value = self.manifest
        producer = AutonomousProducer(research=research, write=write, enrich=enrich, audit=audit)
        self.run_pipeline(producer=producer)
        brief = research.call_args.args[0]
        self.assertIn('skills/alegra-blog-ie/SKILL.md', brief['skills'])
        write.assert_called_once_with(brief, research.return_value)
        enrich.assert_called_once_with(brief, write.return_value)
        audit.assert_called_once_with(brief, enrich.return_value)

    def draft_setup(self, optimize=False):
        # Contrato draft probado SOLO con mocks, sin invocar WordPress ni productores reales.
        configroot = self.directory / 'repo'
        shutil.copytree(ROOT / 'config', configroot / 'config')
        shutil.copytree(ROOT / 'skills', configroot / 'skills')
        shutil.copy(ROOT / 'AGENTS.md', configroot / 'AGENTS.md')
        self.manifest['synthetic'] = False  # Simular contrato live; todo transporte permanece mock.
        client = Mock(base_url='https://blog.alegra.com/mexico', dry_run=False)
        client.get_media.side_effect = lambda mid: next(
            {'source_url': v['url'], 'alt_text': v['alt']} for v in self.manifest['visuals'].values() if v['media_id'] == mid)
        client.create_draft.return_value = {'id': 42}
        client.update_draft.return_value = {'id': 42}
        after = {'id': 42, 'status': 'draft', 'slug': 'tema-ficticio-alfa', 'content': {'raw': self.manifest['content']},
                 'title': {'raw': self.manifest['title']}, 'featured_media': 1}
        if optimize:
            before = dict(after, type='post', link=self.manifest['url'], author=1, date='fixture', meta={}, categories=[], tags=[])
            before = deepcopy(before)
            before['content']['raw'] = self.manifest['content'].replace('muestra42', 'anterior42')
            self.manifest['optimization']['replacements'] = [{'before': 'anterior42', 'after': 'muestra42'}]
            after = dict(before, content={'raw': self.manifest['content']})
            client.get_post.side_effect = [before, after]
            self.inventory['posts'] = [dict(id=42, url=self.manifest['url'], content=before['content']['raw'],
                                           primary_keyword=self.topic['primary_keyword'], intent=self.topic['intent'])]
        else:
            client.get_post.return_value = after
        self.factory = Mock(return_value=client)
        self.rank_reader = Mock()
        self.rank_reader.read.return_value = unavailable_result(
            42, reason='not_found', queried_at='2026-10-12T00:00:00+00:00')
        self.rank_factory = Mock(return_value=self.rank_reader)
        self.pipeline = EditorialPipeline(configroot, client_factory=self.factory,
                                          rank_math_reader_factory=self.rank_factory)
        live_probe = Mock()
        live_probe.check.return_value = True
        live_probe.functional.return_value = True
        return client, live_probe

    def test_draft_create_one_write_allowlisted_fields_postflight(self):
        client, probe = self.draft_setup()
        result = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(result['state'], 'DRAFT_SAVED_PREVIEW_REQUIRED', result)
        self.assertEqual(result['post_id'], 42)
        client.create_draft.assert_called_once()
        client.update_draft.assert_not_called()
        fields = client.create_draft.call_args.args[0]
        self.assertEqual(set(fields), {'content', 'title', 'slug', 'featured_media'})
        self.assertNotIn('meta', fields)
        self.assertEqual(result['write_attempts'], 1)

    def test_draft_optimize_only_explicit_id_no_slug_or_meta_write(self):
        client, probe = self.draft_setup(optimize=True)
        result = self.run_pipeline(mode='draft', probe=probe, target_post_id=42)
        self.assertEqual(result['state'], 'DRAFT_SAVED_PREVIEW_REQUIRED', result)
        client.update_draft.assert_called_once_with(42, {'content': self.manifest['content']})
        client.create_draft.assert_not_called()
        self.assertTrue((self.directory / 'run/before.json').exists())

    def test_write_timeout_records_unknown_and_never_retries(self):
        client, probe = self.draft_setup()
        client.create_draft.side_effect = RuntimeError('No serializar mensaje remoto')
        result = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(result['state'], 'WRITE_OUTCOME_UNKNOWN')
        self.assertEqual(result['write_attempts'], 1)
        client.create_draft.assert_called_once()
        self.assertNotIn('No serializar', json.dumps(result))

    def test_regression_blocks_further_writes(self):
        client, probe = self.draft_setup()
        client.get_post.return_value['status'] = 'publish'
        result = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(result['state'], 'FAIL_REGRESSION')
        client.create_draft.assert_called_once()

    def test_reused_cover_hash_rejected(self):
        self.inventory['posts'] = [dict(id=10, primary_keyword='zeta', intent='otra intención',
            url='https://blog.alegra.com/mexico/zeta/', content='Texto diferente',
            cover_sha256=self.manifest['visuals']['cover']['sha256'])]
        self.failed('cover')

    def test_official_sources_required(self):
        old = self.manifest['sources'][0]['url']
        new = 'https://alegra.com/mexico/fuente-ficticia/'
        self.manifest['sources'][0]['url'] = new
        self.manifest['content'] = self.manifest['content'].replace(old, new)
        self.evidence[new] = {'active': True}
        self.failed('source_evidence')

    def test_dry_optimize_validates_patch_without_wp(self):
        self.inventory['posts'] = [dict(id=42, primary_keyword=self.topic['primary_keyword'], intent=self.topic['intent'],
            url=self.manifest['url'], content=self.manifest['content'].replace('muestra42', 'anterior42'))]
        self.manifest['optimization']['replacements'] = [{'before': 'anterior42', 'after': 'muestra42'}]
        result = self.run_pipeline(target_post_id=42)
        self.assertEqual(result['state'], 'DRY_RUN_VALIDATED', result)
        self.assertEqual(result['post_id'], 42)
        self.factory.assert_not_called()

    def test_dry_optimize_rejects_other_changes(self):
        self.inventory['posts'] = [dict(id=42, primary_keyword=self.topic['primary_keyword'], intent=self.topic['intent'],
            url=self.manifest['url'], content=self.manifest['content'].replace('muestra42', 'anterior42'))]
        self.failed('optimization_scope', target_post_id=42)

    def test_patch_cannot_change_attributes(self):
        raw = '<!-- wp:paragraph --><p class="protegido">Texto visible</p><!-- /wp:paragraph -->'
        with self.assertRaises(PipelineError):
            paragraph_patch(raw, [{'before': 'protegido', 'after': 'cambio'}])

    def test_malformed_faq_block_rejected(self):
        self.manifest['content'] = self.manifest['content'].replace('"visible": true', '"visible": false')
        self.failed('native_faq')

    def test_structured_credentials_rejected_before_saved(self):
        self.manifest['editorial']['password'] = 'ficticio'
        result = self.run_pipeline()
        self.assertEqual(result['state'], 'STOPPED_BEFORE_WRITE')
        self.assertFalse((self.directory / 'run/manifest.json').exists())

    def test_rank_math_real_reader_result_integrates_provenance(self):
        client, probe = self.draft_setup()
        result = unavailable_result(42, reason='matched', queried_at='2026-10-12T00:00:00+00:00')
        result.update(seo_score=87, focus_keyword='fixture', is_noindex=False)
        self.rank_reader.read.return_value = result
        report = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(report['rank_math_score'], 87)
        self.assertEqual(report['rank_math']['endpoint'], ENDPOINT)
        self.assertEqual(report['rank_math']['post_id'], 42)
        self.assertEqual(report['rank_math']['queried_at'], result['queried_at'])
        self.assertTrue(report['rank_math_publish_ready'])
        self.assertTrue(report['publish_blocked'])
        self.rank_reader.read.assert_called_once_with(42, search=self.manifest['title'])

    def test_unavailable_rank_math_does_not_block_draft(self):
        client, probe = self.draft_setup()
        self.rank_reader.read.side_effect = RuntimeError('Mensaje externo no persistible')
        report = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(report['state'], 'DRAFT_SAVED_PREVIEW_REQUIRED', report)
        self.assertEqual(report['rank_math_score'], 'no disponible')
        self.assertFalse(report['rank_math_publish_ready'])
        self.assertNotIn('Mensaje externo', json.dumps(report))
        client.create_draft.assert_called_once()

    def test_google_chat_failure_never_changes_or_retries_draft(self):
        client, probe = self.draft_setup()
        notifier = Mock()
        notifier.send.side_effect = RuntimeError('respuesta remota sensible')
        self.pipeline.notifier_factory = Mock(return_value=notifier)
        with patch.dict(os.environ, {'GCHAT_WEBHOOK_URL': 'configured-without-reading-it'}, clear=False):
            report = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(report['state'], 'DRAFT_SAVED_PREVIEW_REQUIRED')
        client.create_draft.assert_called_once()
        client.update_draft.assert_not_called()
        notifier.send.assert_called_once()
        self.assertNotIn('respuesta remota', json.dumps(report))

    def test_rank_math_wrong_post_result_is_unavailable(self):
        client, probe = self.draft_setup()
        self.rank_reader.read.return_value = unavailable_result(43, reason='matched')
        self.rank_reader.read.return_value['seo_score'] = 99
        report = self.run_pipeline(mode='draft', probe=probe)
        self.assertEqual(report['rank_math_score'], 'no disponible')
        self.assertEqual(report['rank_math']['post_id'], 42)


if __name__ == '__main__':
    unittest.main()
