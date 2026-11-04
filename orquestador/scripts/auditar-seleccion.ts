/**
 * Auditoría de selección de una URL: lo que ve el selector, con datos reales.
 *
 *   node scripts/auditar-seleccion.ts "https://blog.alegra.com/mexico/estatus-de-declaracion-anual" mx
 */
import { loadEnv, getGscAccessToken } from '../src/auth.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { normalizarUrl } from '../src/core/urls.ts';
import { clasificarTipoContenido } from '../src/jobs/tipoContenido.ts';
import { construirPerfiles, marcarCanibalizacion } from '../src/jobs/atribucion.ts';
import { CONFIG_POR_DEFECTO, elegirTrabajoDelDia, evaluarUrl } from '../src/jobs/seleccion.ts';
import { efectoDe } from '../src/pipeline/decidir.ts';
import { wpConfigFor, fetchInventory } from '../src/connectors/wordpress.ts';

loadEnv();
const url = normalizarUrl(process.argv[2] ?? 'https://blog.alegra.com/mexico/estatus-de-declaracion-anual');
const marketId = process.argv[3] ?? 'mx';
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const now = new Date();
const { token } = await getGscAccessToken(now);

const pedir = async (w: ReturnType<typeof windowEndingAt>) => {
  const r = await querySearchAnalytics({
    accessToken: token,
    siteUrl: market.gscProperty,
    window: w,
    dimensions: ['page', 'query'],
    pageContains: market.basePath || '/',
    rowLimit: 25_000,
    maxRows: 25_000,
  });
  return (r.ok ? r.rows : [])
    .filter((x) => (x.page ?? '').length > 0 && (x.query ?? '').length > 0)
    .map((x) => ({
      page: x.page as string,
      query: x.query as string,
      clicks: x.clicks,
      impressions: x.impressions,
      ctr: x.ctr,
      position: x.position,
    }));
};

const actual = windowEndingAt(reportingCutoff(now, 3), 28);
const previa = windowEndingAt(reportingCutoff(new Date(actual.start), 1), 28);
const anio = windowEndingAt(new Date(new Date(actual.end).setFullYear(new Date(actual.end).getFullYear() - 1)), 28);

const [filasActual, filasPrevia, filasAnio] = await Promise.all([pedir(actual), pedir(previa), pedir(anio)]);

let inventario: Array<{ url: string; modified?: string; type?: string }> = [];
try {
  const cfgWp = wpConfigFor(market);
  if (!cfgWp) throw new Error('el mercado no tiene credenciales de WordPress');
  const inv = await fetchInventory(cfgWp, { types: market.wpPostTypes, perPage: 100, maxPages: 10 });
  inventario = inv.articles.map((a) => ({ url: a.url, ...(a.modified ? { modified: a.modified } : {}), ...(a.type ? { type: a.type } : {}) }));
} catch (err) {
  console.log(`sin inventario de WordPress (${(err as Error).message}): el tipo de contenido se deduce de la ruta`);
}

const perfiles = marcarCanibalizacion(
  construirPerfiles({ actual: filasActual, previa: filasPrevia, marketId, basePath: market.basePath || '/', host: market.host, inventario }),
).map((p) => {
  const inv = inventario.find((i) => normalizarUrl(i.url) === p.url);
  return { ...p, tipo: clasificarTipoContenido({ url: p.url, basePath: market.basePath, ...(inv?.type ? { wpType: inv.type } : {}) }) };
});

const perfil = perfiles.find((p) => p.url === url);
const entradaInv = inventario.find((i) => normalizarUrl(i.url) === url);
const tipo = clasificarTipoContenido({ url, basePath: market.basePath, ...(entradaInv?.type ? { wpType: entradaInv.type } : {}) });

console.log(`AUDITORÍA · ${marketId.toUpperCase()} · ${url}`);
console.log(`tipo de contenido: ${tipo}`);
console.log(`ventana actual ${actual.start} → ${actual.end} · previa ${previa.start} → ${previa.end} · año anterior ${anio.start} → ${anio.end}`);
console.log('');

if (!perfil) {
  console.log('sin filas page+query para esta URL en la ventana actual.');
  console.log(`ESTADO: ${evaluarUrl({ url, tipo, market: marketId, programa: 'IE', intencion: 'ambigua', consultas: [] }, now).estado}`);
  process.exit(0);
}

const del = (q: (typeof perfil.consultas)[number]) => {
  const p = filasPrevia.find((f) => normalizarUrl(f.page) === url && f.query === q.query);
  if (!p) return 'nuevo';
  const dImp = q.impressions - p.impressions;
  const dPos = Number((p.position - q.position).toFixed(1));
  return `Δimp ${dImp >= 0 ? '+' : ''}${dImp} · Δpos ${dPos >= 0 ? '+' : ''}${dPos}`;
};

console.log('consulta                                    clics  impres.   ctr   pos   cambio vs periodo previo');
console.log('─'.repeat(104));
for (const q of [...perfil.consultas].sort((a, b) => b.impressions - a.impressions).slice(0, 10)) {
  console.log(
    `${q.query.slice(0, 40).padEnd(40)} ${String(q.clicks).padStart(6)} ${String(q.impressions).padStart(8)} ${(q.ctr * 100).toFixed(2).padStart(6)}% ${q.position.toFixed(1).padStart(5)}   ${del(q)}`,
  );
}

const enAnio = filasAnio.filter((f) => normalizarUrl(f.page) === url);
if (enAnio.length > 0) {
  const impAnio = enAnio.reduce((a, f) => a + f.impressions, 0);
  const impHoy = perfil.consultas.reduce((a, q) => a + q.impressions, 0);
  console.log('');
  console.log(`estacionalidad: ${impAnio.toLocaleString('es-MX')} impresiones en el mismo periodo del año pasado vs ${impHoy.toLocaleString('es-MX')} ahora`);
}

const otras = perfiles.filter((p) => p.url !== url && p.consultas.some((c) => perfil.consultas.some((q) => q.query === c.query)));
if (otras.length > 0) {
  console.log('');
  console.log(`posible canibalización con ${otras.length} URL(s) del mismo mercado: ${otras.slice(0, 3).map((p) => p.url).join(', ')}`);
}

const decision = evaluarUrl(perfil, now, CONFIG_POR_DEFECTO);
const efecto = efectoDe(decision);
const global = elegirTrabajoDelDia(perfiles, now, CONFIG_POR_DEFECTO);

console.log('');
console.log(`ESTADO de esta URL: ${efecto.estado}`);
console.log(`motivo: ${efecto.motivo}`);
if (efecto.puntuacion) {
  console.log(`puntuación: ${efecto.puntuacion.total}/100 · ${Object.entries(efecto.puntuacion.desglose).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  const pen = Object.entries(efecto.puntuacion.penalizaciones);
  if (pen.length > 0) console.log(`penalizaciones: ${pen.map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
if (efecto.hipotesis) {
  console.log(`hipótesis: ${efecto.hipotesis.problema}`);
  console.log(`  consulta: ${efecto.hipotesis.consulta}`);
  console.log(`  cambio: ${efecto.hipotesis.cambioMinimo}`);
  console.log(`  KPI: ${efecto.hipotesis.kpi} · revisión ${efecto.hipotesis.revisionDias} días`);
} else {
  console.log('hipótesis: ninguna verificable con estos datos');
}
console.log(`efecto permitido: ${efecto.puedeBrief ? 'brief' : 'nada'} · tokens ${efecto.tokensEstimados}`);
console.log('');
console.log(`decisión del día en ${marketId.toUpperCase()}: ${global.estado}${global.url ? ` · ${global.url}` : ''}`);
