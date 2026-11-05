/**
 * Detector de URLs rojas.
 *
 *   node scripts/urls-rojas.ts --market=ve [--top=40] [--dias=90] [--avisar]
 *
 * Toma las páginas con más impresiones de Search Console, las pide una por una y
 * dice cuáles devuelven 404/410. Guarda el estado en
 * `data/estado/urls-rojas/<mercado>.json` y el informe en `data/reportes/`.
 *
 * Solo lee: no escribe en el blog ni gasta tokens.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { windowEndingAt, reportingCutoff } from '../src/core/periods.ts';
import { agruparPorUrl, claveDeUrl, clasificar, resumen, tablaMarkdown, type ChequeoUrl } from '../src/jobs/urlsRojas.ts';

const arg = (n: string, d?: string) => {
  const p = process.argv.find((a) => a.startsWith(`--${n}=`));
  return p ? p.slice(n.length + 3) : d;
};
const flag = (n: string) => process.argv.includes(`--${n}`);

const marketId = arg('market', 'mx')!;
const top = Math.max(5, Number(arg('top', '40')));
const dias = Math.max(7, Number(arg('dias', '90')));
const minimo = Math.max(0, Number(arg('min-imp', '100')));

loadEnv();
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const ahora = new Date();

console.log(`URLS ROJAS · ${marketId.toUpperCase()} · top ${top} por impresiones · ventana ${dias} días`);

const { token } = await getGscAccessToken(ahora);
const window = windowEndingAt(reportingCutoff(ahora, 3), dias);
console.log(`ventana: ${window.start} → ${window.end}`);

// Dos consultas, no una: con page×query el límite de filas se llena de consultas
// y desaparecen páginas del ranking (Venezuela pasó de 12.308 a 18). El ranking
// se pide solo por página; la consulta de cada URL se pide aparte y solo sirve
// para saber qué tema la sostenía si hay que restaurarla.
const gsc = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window,
  dimensions: ['page'],
  rowLimit: 25_000,
  maxRows: 50_000,
});
if (!gsc.ok) {
  console.error(`✖ Search Console: ${gsc.error ?? 'sin datos'}`);
  process.exit(1);
}

const filas = (gsc.rows ?? []).map((f) => {
  const r = f as { page?: string; keys?: string[]; impressions?: number; clicks?: number };
  return {
    url: String(r.page ?? r.keys?.[0] ?? ''),
    impresiones: Number(r.impressions ?? 0),
    clics: Number(r.clicks ?? 0),
  };
});

// La consulta que más impresiones trae a cada URL: el tema si hay que restaurarla.
const consultaDe = new Map<string, { consulta: string; impresiones: number }>();
const gscConsultas = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window,
  dimensions: ['page', 'query'],
  rowLimit: 25_000,
  maxRows: 50_000,
});
for (const f of gscConsultas.rows ?? []) {
  const r = f as { page?: string; query?: string; keys?: string[]; impressions?: number };
  const url = String(r.page ?? r.keys?.[0] ?? '');
  const consulta = String(r.query ?? r.keys?.[1] ?? '');
  if (!url || !consulta) continue;
  const impresiones = Number(r.impressions ?? 0);
  const clave = claveDeUrl(url);
  const previo = consultaDe.get(clave);
  if (!previo || impresiones > previo.impresiones) consultaDe.set(clave, { consulta, impresiones });
}

// Solo el blog del mercado: `sc-domain:alegra.com` devuelve todas las subsedes
// (Colombia, Costa Rica, México…), así que el filtro es por ruta, no por host.
const prefijo = `${market.host}${market.basePath ?? ''}`;
const delBlog = agruparPorUrl(filas)
  .filter((f) => f.url.includes(prefijo) && f.impresiones >= minimo)
  .slice(0, top);

console.log(`páginas a revisar: ${delBlog.length} (de ${agruparPorUrl(filas).length} con datos)`);

const UA = 'curl/8.7.1';
const chequeos: ChequeoUrl[] = [];
for (const [i, f] of delBlog.entries()) {
  process.stdout.write(`\r  ${i + 1}/${delBlog.length} …${' '.repeat(12)}`);
  let http = 0;
  let destino: string | undefined;
  try {
    const res = await fetch(f.url, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': UA, Accept: 'text/html' },
      signal: AbortSignal.timeout(20_000),
    });
    http = res.status;
    const loc = res.headers.get('location');
    if (loc) destino = new URL(loc, f.url).toString();
  } catch {
    http = 0;
  }
  const consulta = consultaDe.get(claveDeUrl(f.url))?.consulta;
  chequeos.push({
    ...f,
    estado: clasificar(http, f.url, destino),
    http,
    ...(destino ? { destino } : {}),
    ...(consulta ? { consulta } : {}),
  });
  await new Promise((r) => setTimeout(r, 250));
}
process.stdout.write('\r' + ' '.repeat(40) + '\r');

const r = resumen(chequeos);
console.log(tablaMarkdown(chequeos, 12));
console.log(
  `\nrevisadas ${r.revisadas} · sanas ${r.sanas} · redirigidas ${r.redirigidas} · RO TAS ${r.rotas} · sin comprobar ${r.indeterminadas}`.replace('RO TAS', 'rotas'),
);
if (r.rotas) console.log(`impresiones en riesgo: ${Math.round(r.impresionesEnRiesgo).toLocaleString('es-MX')}`);

const fecha = ahora.toISOString().slice(0, 10);
const estadoDir = join(ROOT, 'data', 'estado', 'urls-rojas');
const reportesDir = join(ROOT, 'data', 'reportes');
mkdirSync(estadoDir, { recursive: true });
mkdirSync(reportesDir, { recursive: true });

writeFileSync(
  join(estadoDir, `${marketId}.json`),
  `${JSON.stringify({ market: marketId, revisado: ahora.toISOString(), ventana: window, resumen: r, filas: chequeos }, null, 2)}\n`,
  'utf8',
);

const rojas = chequeos.filter((c) => c.estado === 'rota');
const md = [
  `# URLs rojas — ${marketId.toUpperCase()}`,
  '',
  `Revisado: ${ahora.toISOString().slice(0, 16).replace('T', ' ')} · ventana ${window.start} → ${window.end} · top ${delBlog.length} por impresiones`,
  '',
  `**Rotas: ${r.rotas}** · impresiones en riesgo: ${Math.round(r.impresionesEnRiesgo).toLocaleString('es-MX')}`,
  '',
  tablaMarkdown(chequeos, top),
  '',
  rojas.length
    ? ['## Qué hacer', '', ...rojas.map((c) => `- \`${c.url}\` → **restaurar la misma URL** (HTTP ${c.http}). No cambiar el slug: esa URL ya tiene historial.`)].join('\n')
    : '## Qué hacer\n\nNinguna rota. Nada que reparar.',
  '',
].join('\n');
const rutaInforme = join(reportesDir, `urls-rojas-${marketId}-${fecha}.md`);
writeFileSync(rutaInforme, md, 'utf8');
console.log(`informe: ${rutaInforme}`);

const webhook = process.env.GCHAT_WEBHOOK_URL ?? '';
if (rojas.length && flag('avisar') && webhook) {
  const texto = [
    `🔴 ${marketId.toUpperCase()} · ${rojas.length} URL(s) rota(s)`,
    '',
    ...rojas.slice(0, 5).map((c) => `• ${c.url}\n  HTTP ${c.http} · ${Math.round(c.impresiones).toLocaleString('es-MX')} impresiones a 90 días`),
    '',
    'Restaurar la misma URL. No cambiar el slug.',
  ].join('\n');
  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: texto }),
    });
    console.log(res.ok ? 'aviso enviado al chat' : `aviso NO enviado (HTTP ${res.status})`);
  } catch (err) {
    console.log(`aviso NO enviado: ${(err as Error).message}`);
  }
}
