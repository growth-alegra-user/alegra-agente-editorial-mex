"""Inventario + radar local. Solo GET; stdout contiene únicamente estado y totales."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

from workflows.produccion.editorial_contract import skill_context
from workflows.produccion.editorial_pipeline import safe_data, store_json
from workflows.radar.editorial_radar import recommend, signals
from workflows.radar.inventory import InventoryCollector, InventoryError

ROOT = Path(__file__).resolve().parents[2]


def markdown_report(snapshot, findings, recommendations):
    # Archivo privado local; ningún título o extracto se imprime en stdout.
    lines = ['# Radar editorial IE México', '',
             'Señales para revisión; ninguna confirma canibalización ni autoriza escribir.', '',
             f"Inventario completo: {snapshot['complete']}",
             'Fecha de captura (Ciudad de México): ' + datetime.fromisoformat(snapshot['captured_at']).astimezone(ZoneInfo('America/Mexico_City')).isoformat(),
             f"Rank Math completo: {snapshot['rank_math_complete']}",
             'URL normalizada tomada de link REST; canonical HTML no verificado.', '',
             '| Estado | Total |', '|---|---:|']
    for status, count in snapshot['counts_by_status'].items():
        lines.append(f'| {status} | {count if count is not None else "no verificable"} |')
    lines += ['', '## Señales', '']
    for finding in findings:
        lines.append(f"- {finding['kind']}: post IDs {', '.join(map(str, finding['post_ids']))}; revisión pendiente.")
        evidence = json.dumps(finding['evidence'], ensure_ascii=False).replace('`', '\\`').replace('<', '&lt;').replace('>', '&gt;')
        lines.append(f'  Evidencia: `{evidence}`')
    lines += ['', '## Recomendaciones', '']
    for item in recommendations:
        label = item['title'].replace('\n', ' ').replace('`', '').replace('<', '&lt;').replace('>', '&gt;')
        lines.append(f"- {item['action']} — post_id: {item['post_id']} — {label}. Motivos: {', '.join(item['reasons'])}.")
    if not snapshot['complete']:
        lines += ['Radar bloqueado. No utilizar los datos parciales; repetir inventario.']
    return '\n'.join(lines) + '\n'


def run_inventory_radar(output_dir, queue, policy, *, collector=None, root=ROOT):
    output_dir, root = Path(output_dir).resolve(), Path(root).resolve()
    # Evitar archivos privados en rutas versionables del repositorio.
    if output_dir.is_relative_to(root) and not output_dir.is_relative_to(root / 'artifacts'):
        raise InventoryError('Guardar inventario solo fuera del repositorio o dentro de artifacts/.')
    output_dir.mkdir(parents=True, exist_ok=False, mode=0o700)
    safe_data(queue)
    rules = policy['inventory']
    collector = collector or InventoryCollector(per_page=rules['per_page'], max_pages=rules['max_pages'],
                                               rank_config=policy['pipeline']['rank_math_reader'])
    snapshot = collector.collect()
    _, hashes = skill_context(root)
    snapshot['skill_hashes'] = hashes
    safe_data(snapshot)
    store_json(output_dir / 'snapshot.json', snapshot)
    findings, recommendations = [], []
    state = 'INVENTORY_FAILED'
    if snapshot['complete']:
        findings = signals(snapshot, stale_days=rules['stale_days'], title_similarity=rules['title_similarity'],
                           intent_overlap=rules['intent_overlap'], max_age_hours=rules['max_age_hours'])
        recommendations = recommend(snapshot, queue, findings=findings, max_age_hours=rules['max_age_hours'])
        state = 'RADAR_READY'
    result = {'state': state, 'publish_blocked': True, 'signals': findings, 'recommendations': recommendations}
    store_json(output_dir / 'radar.json', result)
    text = markdown_report(snapshot, findings, recommendations)
    safe_data(text)
    with (output_dir / 'report.md').open('x', encoding='utf-8') as report:
        os.chmod(report.name, 0o600)
        report.write(text)
    return {'state': state, 'counts_by_status': snapshot['counts_by_status'],
            'rank_math_complete': snapshot['rank_math_complete'], 'output_dir': str(output_dir)}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--queue', type=Path, default=ROOT / 'config/product-topics.yaml')
    parser.add_argument('--output-dir', type=Path, default=ROOT / 'artifacts/inventory-radar' /
                        datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    args = parser.parse_args(argv)
    try:
        queue = yaml.safe_load(args.queue.read_text(encoding='utf-8'))
        policy = yaml.safe_load((ROOT / 'config/editorial-policy.yaml').read_text(encoding='utf-8'))
        summary = run_inventory_radar(args.output_dir, queue, policy)
        print(json.dumps(summary, ensure_ascii=False))
        return 0 if summary['state'] == 'RADAR_READY' else 1
    except Exception:
        print(json.dumps({'state': 'RADAR_BLOCKED', 'reason': 'Revisar configuración o repetir inventario; detalles privados omitidos.'}, ensure_ascii=False))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
