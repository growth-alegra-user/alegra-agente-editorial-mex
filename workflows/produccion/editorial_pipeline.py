"""IE México: radar → brief/skills → entrega → gates → como máximo un draft.

CLI offline por defecto. Ninguna ruta de este módulo puede publicar.
"""
from __future__ import annotations
import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import tempfile

import yaml

from tools.validate_content import SECRET_PATTERNS
from tools.wordpress_client import WordPressClient, PublishingDisabledError
from workflows.radar.topic_selector import select_topic
from workflows.produccion.editorial_contract import BundleProducer, build_brief, skill_context
from workflows.produccion.editorial_validation import PublicProbe, inventory_valid, validate_delivery

ROOT = Path(__file__).resolve().parents[2]
PROTECTED = ('id', 'type', 'slug', 'link', 'author', 'date', 'status', 'meta',
             'categories', 'tags', 'featured_media', 'title')


class PipelineError(RuntimeError):
    pass


def safe_data(data):
    """No persistir credenciales siquiera si llegan accidentalmente en una entrega."""
    forbidden_keys = {'wp_auth_header', 'authorization', 'api_key', 'access_token', 'password', 'secret'}
    def inspect(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if str(key).casefold() in forbidden_keys and child:
                    raise PipelineError('Campo de credenciales rechazado sin guardar.')
                inspect(child)
        elif isinstance(value, list):
            for child in value:
                inspect(child)
        elif isinstance(value, str) and any(p.search(value) for p in SECRET_PATTERNS.values()):
            raise PipelineError('Valor con posible secreto rechazado sin guardar.')
    inspect(data)
    text = json.dumps(data, ensure_ascii=False)
    injected = os.environ.get('WP_AUTH_HEADER')
    if injected and injected in text:
        raise PipelineError('Entrada contiene autenticación; rechazada sin guardar.')
    if any(p.search(text) for p in SECRET_PATTERNS.values()) or re.search(
            r'(?i)(?:authorization|wp_auth_header)["\s]*[:=]\s*["\s]*(?:Bearer|Basic)\s+\S+', text):
        raise PipelineError('Entrada contiene posible secreto; rechazada sin guardar.')
    return data


def store_json(path, value):
    safe_data(value)
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False, encoding='utf-8') as f:
        temporary = Path(f.name)
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.chmod(temporary, 0o600)
    os.replace(temporary, path)


def paragraph_patch(current, replacements):
    """Cambiar solo texto de bloques core/paragraph, con ancla exacta única.

    Conserva Gutenberg, FAQ/plugin blocks, embeds, shortcodes y atributos byte a byte.
    Otros tipos de optimización requieren un adaptador de bloques revisado.
    """
    proposed = current
    for replacement in replacements:
        before, after = replacement['before'], replacement['after']
        if not before or any(c in before + after for c in '<>[]') or proposed.count(before) != 1:
            raise PipelineError('POST_STRUCTURE_UNSAFE_TO_EDIT')
        start = proposed.index(before)
        spans = list(re.finditer(r'<!-- wp:paragraph(?:\s+\{[^\n]*?\})? -->\s*<p(?: [^>]*?)?>(?P<text>[^<]*)</p>\s*<!-- /wp:paragraph -->', proposed))
        if not any(m.start('text') <= start and start + len(before) <= m.end('text') for m in spans):
            raise PipelineError('POST_STRUCTURE_UNSAFE_TO_EDIT')
        proposed = proposed.replace(before, after, 1)
    if not replacements:
        raise PipelineError('Optimización sin cambios explícitos.')
    return proposed


def rank_math_score(post, field):
    """Solo un campo REST configurado y leído del CMS; nunca input del productor."""
    value = post.get('meta', {}).get(field) if field else None
    if type(value) not in (int, float) or not 0 <= value <= 100:
        return 'no disponible'
    return value


class EditorialPipeline:
    def __init__(self, root=ROOT, client_factory=WordPressClient):
        self.root, self.client_factory = Path(root), client_factory
        self.policy = yaml.safe_load((self.root / 'config/editorial-policy.yaml').read_text())
        self.schema = yaml.safe_load((self.root / 'config/content-schema.yaml').read_text())

    def run(self, *, topics, inventory, producer, asset_root, run_dir,
            mode='dry-run', target_post_id=None, probe=None):
        if mode == 'publish':
            raise PublishingDisabledError('publish bloqueado por código, independientemente de config o puntuación.')
        if mode not in ('dry-run', 'draft'):
            raise PipelineError('Modo inválido.')
        # El directorio es la clave idempotente. Nunca sobrescribir ni repetir una ejecución.
        run_dir = Path(run_dir)
        try:
            run_dir.mkdir(parents=True, exist_ok=False, mode=0o700)
        except FileExistsError:
            raise PipelineError('Ejecución existente; reconciliar antes de usar un nuevo ID.') from None
        report = {'mode': mode, 'state': 'PREPARING', 'post_id': target_post_id,
                  'write_attempts': 0, 'validations': [], 'rank_math_score': 'no disponible',
                  'rank_math_write_status': 'AWAITING_RANK_MATH_APPROVAL',
                  'publish_blocked': True, 'started_at': datetime.now(timezone.utc).isoformat(),
                  'serp_position': 'No verificable', 'competitor_positions': ['No verificable'] * 3,
                  'head_schema': 'No verificable con la fuente actual'}
        def save():
            store_json(run_dir / 'report.json', report)
        def check(name, ok, detail, critical=True):
            report['validations'].append({'name': name, 'passed': bool(ok), 'critical': critical, 'detail': detail})
        save()
        try:
            safe_data(topics)
            safe_data(inventory)
            check('inventory', inventory_valid(inventory, self.policy['pipeline']['inventory_max_age_hours']),
                  'Inventario completo y reciente: publicados, drafts, planificados y cuerpos')
            documents, hashes = skill_context(self.root)
            report['skill_hashes'] = hashes
            report['optional_reference_files'] = [p for p in documents if '/references/' in p]
            check('skill_context', True, 'SKILL.md canónicos completos; referencias presentes cargadas recursivamente')
            selection = select_topic(topics, inventory.get('posts', []), target_post_id,
                                     self.policy['pipeline']['overlap_threshold'])
            report['selection'] = {'action': selection.action, 'reason': selection.reason,
                                   'primary_keyword': selection.topic['primary_keyword']}
            brief = build_brief(selection, documents)
            # Las skills están en memoria para el productor; registrar solo hashes y brief compacto.
            store_json(run_dir / 'brief.json', {k: v for k, v in brief.items() if k != 'skills'})
            manifest = safe_data(producer.prepare(brief))
            store_json(run_dir / 'manifest.json', manifest)
            check('synthetic_boundary', mode == 'dry-run' or manifest.get('synthetic') is False,
                  'Datos ficticios nunca pueden escribir en CMS')
            if mode == 'dry-run' and probe is None:
                probe = OfflineProbe({})
            elif probe is None:
                probe = PublicProbe(sorted(set(self.policy['pipeline']['allowed_public_hosts'])
                                           | set(self.policy['pipeline']['official_source_hosts'])))
            if mode == 'draft' and isinstance(probe, OfflineProbe):
                raise PipelineError('Evidencia offline no autoriza escrituras.')
            report['validations'].extend(validate_delivery(manifest, self.schema, self.policy, inventory,
                                                          selection, Path(asset_root), probe))
            if selection.action == 'optimize':
                baseline = next(p for p in inventory['posts'] if p.get('id') == target_post_id)
                try:
                    proposed = paragraph_patch(baseline['content'], manifest['optimization']['replacements'])
                    scope_ok = proposed == manifest['content'] and baseline['url'] == manifest['url']
                except (KeyError, PipelineError):
                    scope_ok = False
                check('optimization_scope', scope_ok, 'Solo cambios de texto explícitos; permalink conservado')
            if any(c['critical'] and not c['passed'] for c in report['validations']):
                report['state'] = 'STOPPED_BEFORE_WRITE'
                save()
                return report
            report['content_sha256'] = sha256(manifest['content'].encode()).hexdigest()
            report['seo_proposal'] = {k: manifest['seo'][k] for k in ('primary_keyword', 'meta_title', 'meta_description')}
            check('rank_math_actual', False, 'no disponible; integración real pendiente, publish bloqueado', False)
            if mode == 'dry-run':
                report['state'] = 'DRY_RUN_VALIDATED'
                report['planned_operation'] = selection.action
                save()
                return report
            client = self.client_factory()  # exclusivamente tools/wordpress_client.py
            if client.base_url != 'https://blog.alegra.com/mexico' or client.dry_run:
                raise PipelineError('RESOURCE_MISMATCH')
            before = None
            fields = {'content': manifest['content']}
            if selection.action == 'optimize':
                before = client.get_post(target_post_id)
                if (before.get('id') != target_post_id or before.get('status') != 'draft'
                        or before.get('link') != manifest['url'] or before.get('type') != 'post'):
                    raise PipelineError('RESOURCE_MISMATCH o entrada fuera de draft.')
                if any(k not in before for k in PROTECTED):
                    raise PipelineError('PREFLIGHT incompleto.')
                original = before.get('content', {}).get('raw')
                if not isinstance(original, str):
                    raise PipelineError('Falta content.raw para preservar Gutenberg.')
                proposed = paragraph_patch(original, manifest['optimization']['replacements'])
                if proposed != manifest['content']:
                    raise PipelineError('Contenido fuera de cambios autorizados.')
                snapshot = {k: before[k] for k in PROTECTED}
                snapshot['content'] = original
                store_json(run_dir / 'before.json', snapshot)
                report['seo_before'] = {k: before['meta'].get(k, 'no disponible') for k in
                                        ('rank_math_focus_keyword', 'rank_math_title', 'rank_math_description')}
                report['seo_changes'] = {}
                for field, proposal in (('rank_math_focus_keyword', 'primary_keyword'),
                                        ('rank_math_title', 'meta_title'),
                                        ('rank_math_description', 'meta_description')):
                    current = report['seo_before'][field]
                    proposed_value = manifest['seo'][proposal]
                    report['seo_changes'][field] = {
                        'before': current, 'proposed': proposed_value,
                        'decision': 'KEEP' if current == proposed_value else 'UPDATE',
                        'rationale': 'Alineación con keyword e intención de la entrega revisada.',
                        'written': False, 'approval_received': False,
                    }
            elif selection.action == 'create':
                fields.update(title=manifest['title'], slug=manifest['url'].rstrip('/').split('/')[-1],
                              featured_media=manifest['visuals']['cover']['media_id'])
            else:
                raise PipelineError('Selección requiere revisión.')
            # Medios ya existentes: no subir ni modificar archivos en una ejecución editorial.
            for visual in manifest['visuals'].values():
                medium = client.get_media(visual['media_id'])
                if medium.get('source_url') != visual['url'] or medium.get('alt_text') != visual['alt']:
                    raise PipelineError('MEDIA_MISMATCH: validar activos previamente preparados.')
            report['state'] = 'WRITE_STARTED'
            report['write_attempts'] = 1
            save()  # diario durable ANTES de la única mutación; no reintentar un timeout
            result = (client.update_draft(target_post_id, fields) if before
                      else client.create_draft(fields))
            post_id = result.get('id')
            if type(post_id) is not int or post_id <= 0 or (before and post_id != target_post_id):
                raise PipelineError('No se pudo identificar el resultado de escritura.')
            report['post_id'] = post_id
            report['state'] = 'WRITTEN_PENDING_VERIFICATION'
            save()
            after = client.get_post(post_id)
            check('draft_persistence', after.get('id') == post_id and after.get('status') == 'draft'
                  and after.get('content', {}).get('raw') == fields['content'], 'Persistencia CMS del único borrador')
            if before:
                check('protected_invariants', all(before[k] == after.get(k) for k in PROTECTED),
                      'ID, permalink, author, date, metadata, schema, título y taxonomías conservados')
            else:
                check('create_invariants', after.get('slug') == fields['slug']
                      and after.get('title', {}).get('raw') == fields['title']
                      and after.get('featured_media') == fields['featured_media'], 'Slug, título y portada esperados')
            report['rank_math_score'] = rank_math_score(after, self.policy['pipeline']['rank_math_score_field'])
            check('rank_math_actual_postflight', isinstance(report['rank_math_score'], (int, float))
                  and report['rank_math_score'] >= self.policy['seo']['rank_math_target'],
                  {'actual': report['rank_math_score'], 'target': self.policy['seo']['rank_math_target']}, False)
            report['public_render'] = 'NOT_VERIFIED: borrador privado; revisar preview en WordPress'
            report['state'] = ('DRAFT_SAVED_PREVIEW_REQUIRED' if all(c['passed'] for c in report['validations'] if c['critical'])
                               else 'FAIL_REGRESSION')
            save()
            return report
        except Exception:
            # No serializar mensajes externos: podrían incluir credenciales.
            report['state'] = 'WRITE_OUTCOME_UNKNOWN' if report['write_attempts'] else 'STOPPED_BEFORE_WRITE'
            check('execution', False, 'Fallo seguro; consultar reporte y reconciliar ID antes de reintentar.')
            save()
            return report


class OfflineProbe:
    """Resultados ficticios explícitos; únicamente para dry-run reproducible."""
    def __init__(self, evidence):
        self.evidence = evidence

    def check(self, url):
        return self.evidence.get(url, {}).get('active') is True

    def functional(self, asset):
        return self.evidence.get(asset['url'], {}).get('functional') is True


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--mode', choices=('dry-run', 'draft', 'publish'), default='dry-run')
    parser.add_argument('--topics', type=Path, required=True)
    parser.add_argument('--inventory', type=Path, required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--asset-root', type=Path, required=True)
    parser.add_argument('--run-dir', type=Path, required=True)
    parser.add_argument('--target-post-id', type=int)
    parser.add_argument('--offline-evidence', type=Path)
    args = parser.parse_args(argv)
    if args.mode == 'publish':
        parser.exit(2, 'publish permanece bloqueado.\n')
    if args.offline_evidence and args.mode != 'dry-run':
        parser.exit(2, 'Evidencia ficticia solo permitida en dry-run.\n')
    def read(path):
        return yaml.safe_load(path.read_text(encoding='utf-8'))
    try:
        report = EditorialPipeline().run(topics=read(args.topics)['topics'], inventory=read(args.inventory),
            producer=BundleProducer(read(args.manifest)), asset_root=args.asset_root, run_dir=args.run_dir,
            mode=args.mode, target_post_id=args.target_post_id,
            probe=OfflineProbe(read(args.offline_evidence)) if args.offline_evidence else None)
        print(json.dumps({'state': report['state'], 'post_id': report['post_id'],
                          'report': str(args.run_dir / 'report.json')}, ensure_ascii=False))
        return 0 if report['state'] in ('DRY_RUN_VALIDATED', 'DRAFT_SAVED_PREVIEW_REQUIRED') else 1
    except Exception:
        print('Ejecución rechazada; no se muestran detalles sensibles.')
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
