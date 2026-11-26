import { readFileSync } from 'node:fs';
import { loadEnv, getGscAccessToken } from './src/auth.ts';
import { querySearchAnalytics } from './src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from './src/core/periods.ts';
import { huecosDeContenido } from './src/jobs/pareto.ts';
import { extraerAfirmaciones } from './src/drafts/afirmaciones.ts';
import { revisarTildes } from './src/drafts/ortografia.ts';

loadEnv();

// 1. El artículo que publicó hoy Panamá
const url = 'https://blog.alegra.com/panama/que-es-factura-electronica-en-panama/';
const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126' } });
const html = await r.text();
const inicio = html.search(/<h1/i);
const cuerpo = (inicio >= 0 ? html.slice(inicio) : html).split(/Artículos relacionados|Compartir en|Ir al principio/i)[0];
const palabras = cuerpo.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
const enlaces = [...new Set([...cuerpo.matchAll(/href="(https?:\/\/[^"]+)"/gi)].map((m) => m[1]).filter((u) => !/blog\.alegra\.com|alegra\.com/i.test(u)))];
const afirmaciones = extraerAfirmaciones(cuerpo);
const tildes = [...revisarTildes(cuerpo, 'cuerpo')];

console.log(`PUBLICADO HOY (PA)\n  ${url}\n  HTTP ${r.status} · ${palabras} palabras · ${enlaces.length} enlace(s) externo(s) · ${afirmaciones.length} afirmación(es) comprobable(s)`);
for (const e of enlaces.slice(0, 6)) console.log(`  · ${e}`);
console.log(`  ortografía en el cuerpo: ${tildes.length === 0 ? 'sin avisos' : tildes.slice(0, 5).map((t) => `${t.palabra}→${t.sugerencia}`).join(', ')}`);
const titulo = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? '';
const desc = html.match(/<meta name="description" content="([^"]*)"/i)?.[1] ?? '';
console.log(`  title: ${titulo}`);
console.log(`  meta:  ${desc.slice(0, 160)}`);
const avisosTitulo = [...revisarTildes(titulo, 'título SEO'), ...revisarTildes(desc, 'meta')];
console.log(`  ortografía indexada: ${avisosTitulo.length === 0 ? 'sin avisos' : avisosTitulo.map((a) => `${a.palabra}→${a.sugerencia}`).join(', ')}`);

// 2. Los huecos que justificaron una creación en Panamá
const now = new Date();
const { token } = await getGscAccessToken(now);
const w = windowEndingAt(reportingCutoff(now, 3), 28);
const g = await querySearchAnalytics({
  accessToken: token,
  siteUrl: 'sc-domain:alegra.com',
  window: w,
  dimensions: ['page', 'query'],
  pageContains: '/panama/',
  rowLimit: 25000,
  maxRows: 25000,
});
const huecos = huecosDeContenido((g.rows ?? []), { minimoImpresiones: 500, desdePosicion: 15, top: 6 });
console.log(`\nHUECOS DE DEMANDA EN PANAMÁ (500+ impresiones, fuera del top 15)`);
for (const h of huecos) console.log(`  · «${h.consulta}» — ${Math.round(h.impresiones)} impresiones · mejor posición ${h.mejorPosicion.toFixed(1)}`);
