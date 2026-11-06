/**
 * Etapas 1 y 2 del brief — estrategia y auditoría on-page de una URL.
 *
 *   node scripts/etapa2.ts --market=mx --url=practicas-indebidas-al-emitir-facturas
 *
 * Solo lee. Sin DataForSEO, sin Ahrefs, sin tokens de modelo. Escribe el
 * documento en data/pilotos/ para revisión editorial antes de tocar nada.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor, fetchInventory } from '../src/connectors/wordpress.ts';
import { fetchLivePost } from '../src/drafts/intervene.ts';
import { windowEndingAt, reportingCutoff } from '../src/core/periods.ts';
import { leerEvidencia, medirUrlViva } from '../src/editorial/evidencia.ts';
import { decidirEstrategia, renderEstrategia } from '../src/editorial/estrategia.ts';
import { auditarOnPage, renderAuditoria } from '../src/editorial/auditoria.ts';

const arg = (n: string, d?: string) => {
  const p = process.argv.find((a) => a.startsWith(`--${n}=`));
  return p ? p.slice(n.length + 3) : d;
};

const marketId = arg('market', 'mx')!;
const objetivo = arg('url');
if (!objetivo) {
  console.error('falta --url=<slug o URL de la entrada>');
  process.exit(1);
}

loadEnv();
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const wpCfg = wpConfigFor(market);
if (!wpCfg) {
  console.error(`sin credenciales de WordPress para ${marketId}`);
  process.exit(1);
}

const ahora = new Date();
const corte = reportingCutoff(ahora, 3);
const ventana = windowEndingAt(corte, 90);
const ventanaPrevia = windowEndingAt(new Date(new Date(ventana.start).getTime() - 86_400_000), 90);

console.log(`ETAPAS 1 Y 2 · ${marketId.toUpperCase()} · ${objetivo}`);
console.log(`ventana ${ventana.start} → ${ventana.end} · anterior ${ventanaPrevia.start} → ${ventanaPrevia.end}`);

const { token } = await getGscAccessToken(ahora);
const inventario = await fetchInventory(wpCfg, { types: market.wpPostTypes ?? ['posts'] });

let ev = await leerEvidencia({
  token,
  gscProperty: market.gscProperty,
  marketId,
  host: market.host,
  basePath: market.basePath,
  ventana,
  ventanaPrevia,
  inventario: inventario.articles.map((a) => ({ url: a.url, ...(a.modified ? { modified: a.modified } : {}), ...(a.type ? { type: a.type } : {}) })),
  objetivo,
});

let titulo = '';
let html = '';
ev = await medirUrlViva(wpCfg, ev, async (cfg, slug, types) => {
  const vivo = await fetchLivePost(cfg, slug, types ?? market.wpPostTypes);
  if (!vivo) return null;
  titulo = vivo.title ?? '';
  html = vivo.content ?? '';
  return { ...(vivo.content ? { content: vivo.content } : {}), ...(vivo.modified ? { modified: vivo.modified } : {}) };
});

if (!html) {
  console.error('no se pudo leer el contenido vivo: la URL no existe publicada');
  process.exit(1);
}

const veredicto = decidirEstrategia(ev);
// Sin título de WordPress se usa el slug legible: la auditoría nunca inventa texto.
const tituloRespaldo = ev.url.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') ?? '';
const auditoria = auditarOnPage({
  ev,
  html,
  title: titulo || tituloRespaldo,
  anioVigente: ahora.getFullYear(),
});

const documento = [
  `# Etapas 1 y 2 — ${marketId.toUpperCase()}`,
  '',
  `**URL:** ${ev.url}`,
  `**Fecha:** ${ahora.toISOString().slice(0, 10)} · **Fuentes:** Search Console, inventario y contenido vivo`,
  `**Coste:** 0 · sin DataForSEO, sin Ahrefs, sin tokens de modelo`,
  '',
  '---',
  '',
  renderEstrategia(veredicto, ev),
  '---',
  '',
  renderAuditoria(auditoria, titulo),
].join('\n');

console.log('');
console.log(documento);

const dir = join(ROOT, 'data', 'pilotos');
mkdirSync(dir, { recursive: true });
const slug = ev.url.replace(/^https?:\/\/[^/]+/i, '').split('/').filter(Boolean).pop() ?? 'url';
const ruta = join(dir, `etapas-${marketId}-${slug}-${ahora.toISOString().slice(0, 10)}.md`);
writeFileSync(ruta, `${documento}\n`, 'utf8');
console.log('');
console.log(`documento: ${ruta}`);
