#!/usr/bin/env node
/**
 * Intervención de una entrada publicada: respaldo + diff + informe.
 *
 * Por defecto NO escribe en WordPress. Solo con `--aplicar` hace el PATCH, y en
 * ese caso el respaldo ya quedó guardado antes.
 *
 * Uso:
 *   node scripts/intervenir.ts --market=mx --slug=constancia-de-situacion-fiscal
 *   node scripts/intervenir.ts --market=mx --slug=... --aplicar
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import {
  fetchLivePost,
  diffIntervention,
  saveBackup,
  backupDir,
  renderDiffMarkdown,
  applyIntervention,
  missingImages,
} from '../src/drafts/intervene.ts';
import type { DraftContent } from '../src/drafts/render.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, def?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
const flag = (k: string): boolean => args.includes(`--${k}`);

const marketId = get('market', 'mx')!;
const slug = get('slug')!;
const aplicar = flag('aplicar');

if (!slug) {
  console.error('Falta --slug=<slug de la entrada>');
  process.exit(1);
}

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);
if (!cfg) {
  console.error('Sin credenciales de WordPress.');
  process.exit(1);
}

// 1. Leer la entrada viva.
const live = await fetchLivePost(cfg, slug, market.wpPostTypes);
if (!live) {
  console.error(`No existe una entrada publicada con slug «${slug}» en ${marketId}.`);
  process.exit(1);
}

// 2. Respaldo íntegro ANTES de cualquier cosa.
const dir = backupDir(join('data', 'intervenciones'), slug);
const backup = saveBackup(dir, live);
console.log(`respaldo: ${backup.json}`);
console.log(`respaldo: ${backup.html}`);

// 3. Propuesta: el borrador generado para esta URL.
const draftBase = `${marketId}-${live.link.replace(/^https?:\/\/[^/]+\//, '').replace(/\/$/, '').replace(/[^a-z0-9-]+/gi, '-')}`;
const metaPath = join('data', 'borradores', `${draftBase}.json`);
const htmlPath = join('data', 'borradores', `${draftBase}.html`);

if (!existsSync(metaPath) || !existsSync(htmlPath)) {
  console.error(`No hay propuesta generada para esta entrada (${metaPath}).`);
  process.exit(1);
}

const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { content: DraftContent };
const html = readFileSync(htmlPath, 'utf8');

// 4. Diff.
const diff = diffIntervention(live, meta.content, html);
mkdirSync(dir, { recursive: true });
const informe = join(dir, 'PROPUESTA.md');
writeFileSync(informe, renderDiffMarkdown(diff), 'utf8');

console.log('');
console.log('--- DIFF ---');
console.log(`URL        : ${diff.url}  (no cambia)`);
console.log(`título     : ${diff.title.changed ? 'CAMBIA' : 'igual'}`);
console.log(`  antes    : ${diff.title.before}`);
console.log(`  después  : ${diff.title.after}`);
console.log(`meta       : ${diff.meta.changed ? 'CAMBIA' : 'igual'}`);
console.log(`  antes    : ${diff.meta.before.slice(0, 110)}`);
console.log(`  después  : ${diff.meta.after.slice(0, 110)}`);
console.log(`palabras   : ${diff.words.before} → ${diff.words.after}`);
console.log(`H2         : ${diff.headings.before.h2} → ${diff.headings.after.h2}`);
console.log(`H3         : ${diff.headings.before.h3} → ${diff.headings.after.h3}`);
console.log(`informe    : ${informe}`);

if (!aplicar) {
  console.log('');
  console.log('Sin cambios en WordPress. Para aplicar: añade --aplicar');
  process.exit(0);
}

// 4.5 Salvaguarda: no se puede borrar ninguna imagen del artículo original.
const perdidas = missingImages(live.content, html);
if (perdidas.length > 0) {
  console.error('');
  console.error(`✖ ABORTADO: la propuesta eliminaría ${perdidas.length} imagen(es) del artículo:`);
  for (const p of perdidas) console.error(`   - ${p}`);
  console.error('   Restáuralas en el borrador antes de aplicar. No se ha tocado WordPress.');
  process.exit(1);
}

// 5. Aplicar y verificar.
// Por defecto SOLO se envía el contenido: el título y el extracto los gobierna
// Rank Math, y cambiarlos puede empeorar el empaquetado del SERP.
const incluirTitulo = flag('titulo');
const incluirExtracto = flag('extracto');
const res = await applyIntervention(cfg, live.id, {
  content: html,
  ...(incluirTitulo ? { title: meta.content.title } : {}),
  ...(incluirExtracto ? { excerpt: meta.content.metaDescription } : {}),
});
console.log('');
console.log(`PATCH: HTTP ${res.status} · ${res.detail}`);
console.log(`campos enviados: content${incluirTitulo ? ' + title' : ''}${incluirExtracto ? ' + excerpt' : ''}`);

// 6. Postflight: releer y comprobar que la URL no cambió.
const despues = await fetchLivePost(cfg, live.slug, market.wpPostTypes);
if (!despues) {
  console.error('✖ POSTFLIGHT: no se pudo releer la entrada.');
  process.exit(1);
}
console.log(`POSTFLIGHT slug: ${despues.slug} ${despues.slug === live.slug ? '✔ igual' : '✖ CAMBIÓ'}`);
console.log(`POSTFLIGHT link: ${despues.link} ${despues.link === live.link ? '✔ igual' : '✖ CAMBIÓ'}`);
console.log(`POSTFLIGHT estado: ${despues.status}`);
