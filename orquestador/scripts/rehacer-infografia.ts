#!/usr/bin/env node
/**
 * Vuelve a renderizar la infografía de una propuesta con la plantilla vigente.
 * Útil cuando se corrige el diseño sin repetir toda la cadena (que cuesta tokens).
 *
 * Uso: node scripts/rehacer-infografia.ts --dir=data/propuestas/mx-xxx
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/auth.ts';
import { writeInfographicHtml, renderInfographic, clip } from '../src/jobs/infographic.ts';

const args = process.argv.slice(2);
const dirArg = args.find((a) => a.startsWith('--dir='))?.split('=').slice(1).join('=');
if (!dirArg) {
  console.error('falta --dir=data/propuestas/<carpeta>');
  process.exit(1);
}

const dir = join(ROOT, dirArg);
const contenido = JSON.parse(readFileSync(join(dir, 'contenido.json'), 'utf8'));

const cards = contenido.sections.slice(0, 4).map((s: { h2: string; paragraphs: string[] }) => ({
  title: s.h2.replace(/^(¿|¡)/, ''),
  text: s.paragraphs[0] ?? '',
}));

const html = writeInfographicHtml(join(dir, 'infografia.html'), {
  line1: contenido.title.split(':')[0]!.slice(0, 42),
  line2: (contenido.title.split(':')[1] ?? 'guía práctica').trim().slice(0, 42),
  subtitle: contenido.metaDescription,
  cards,
  steps: ['Revisa el requisito vigente', 'Aplica el procedimiento', 'Verifica el resultado'],
  source: `Fuente: Servicio de Administración Tributaria. Consulta: ${new Date().toISOString().slice(0, 10)}.`,
});

const r = renderInfographic(html, join(dir, 'infografia.png'));
console.log(r.ok ? `OK ${r.width}×${r.height} → ${r.png}` : `FALLÓ: ${r.error}`);
console.log('títulos:', cards.map((c: { title: string }) => clip(c.title, 58)).join(' | '));
console.log('textos:', cards.map((c: { text: string }) => clip(c.text, 168)).join(' || '));
