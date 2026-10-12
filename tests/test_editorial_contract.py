"""Contrato real de skills monolíticas; solo transporte CMS/proveedores se simulan."""
from hashlib import sha256
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock

from editorial_fixtures import fixture
from workflows.produccion.editorial_contract import SKILLS, BundleProducer, build_brief, skill_context
from workflows.produccion.editorial_pipeline import EditorialPipeline, OfflineProbe
from workflows.radar.topic_selector import select_topic

ROOT = Path(__file__).resolve().parents[1]


class SkillContextTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / 'repo'
        self.root.mkdir()
        shutil.copy(ROOT / 'AGENTS.md', self.root / 'AGENTS.md')
        shutil.copytree(ROOT / 'config', self.root / 'config')
        # Copias exactas de los siete SKILL.md reales: ningún recurso inventado.
        for skill in SKILLS:
            folder = self.root / 'skills' / skill
            folder.mkdir(parents=True)
            shutil.copy(ROOT / 'skills' / skill / 'SKILL.md', folder / 'SKILL.md')
        self.assets = Path(self.tmp.name) / 'assets'
        self.assets.mkdir()
        self.topic, self.manifest, self.inventory, self.evidence = fixture(self.assets)

    def tearDown(self):
        self.tmp.cleanup()

    def test_installed_monolithic_blog_skill_is_complete_canonical(self):
        documents, hashes = skill_context(ROOT)
        name = 'skills/alegra-blog-ie/SKILL.md'
        expected = (ROOT / name).read_text(encoding='utf-8')
        self.assertEqual(documents[name], expected)
        self.assertEqual(hashes[name], sha256(expected.encode()).hexdigest())
        brief = build_brief(select_topic([self.topic], []), documents)
        self.assertEqual(brief['canonical_blog_skill'], name)
        self.assertEqual(brief['skills'][name], expected)

    def test_pipeline_works_with_real_monolithic_skills_without_references(self):
        documents, hashes = skill_context(self.root)
        self.assertEqual(len(documents), len(SKILLS) + 1)
        self.assertEqual(set(documents), set(hashes))
        for filename in ('countries/mx.md', 'tax-sources.md', 'sector-intelligence.md'):
            self.assertFalse((self.root / 'skills/alegra-blog-ie/references' / filename).exists())
        client_factory = Mock(side_effect=AssertionError('WP prohibido en dry-run'))
        report = EditorialPipeline(self.root, client_factory=client_factory).run(
            topics=[self.topic], inventory=self.inventory, producer=BundleProducer(self.manifest),
            asset_root=self.assets, run_dir=self.root / 'run', probe=OfflineProbe(self.evidence))
        self.assertEqual(report['state'], 'DRY_RUN_VALIDATED', report)
        self.assertEqual(report['optional_reference_files'], [])
        self.assertTrue(next(v for v in report['validations'] if v['name'] == 'skill_context')['passed'])
        client_factory.assert_not_called()

    def test_nested_optional_references_reach_brief_with_complete_content_and_hash(self):
        names = ('skills/alegra-blog-ie/references/future/nested/context.md',
                 'skills/alegra-base/references/future/deep/brand.md')
        for name in names:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('Recurso opcional ficticio para probar descubrimiento recursivo.\n', encoding='utf-8')
        documents, hashes = skill_context(self.root)
        brief = build_brief(select_topic([self.topic], []), documents)
        for name in names:
            expected = (self.root / name).read_text(encoding='utf-8')
            self.assertEqual(brief['skills'][name], expected)
            self.assertEqual(hashes[name], sha256(expected.encode()).hexdigest())
        self.assertEqual(documents['skills/alegra-blog-ie/SKILL.md'],
                         (ROOT / 'skills/alegra-blog-ie/SKILL.md').read_text(encoding='utf-8'))

    def test_missing_required_skill_md_still_blocks_pipeline(self):
        (self.root / 'skills/alegra-blog-ie/SKILL.md').unlink()
        client_factory = Mock(side_effect=AssertionError('WP prohibido'))
        report = EditorialPipeline(self.root, client_factory=client_factory).run(
            topics=[self.topic], inventory=self.inventory, producer=BundleProducer(self.manifest),
            asset_root=self.assets, run_dir=self.root / 'run', probe=OfflineProbe(self.evidence))
        self.assertEqual(report['state'], 'STOPPED_BEFORE_WRITE')
        self.assertEqual(report['write_attempts'], 0)
        client_factory.assert_not_called()


if __name__ == '__main__':
    unittest.main()
