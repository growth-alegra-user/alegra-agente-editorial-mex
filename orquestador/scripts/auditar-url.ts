/**
 * Auditoría de una URL con datos reales de Search Console (página + consulta).
 *
 * No llama al modelo y no escribe nada: solo lee GSC y calcula.
 *
 *   node scripts/auditar-url.ts "https://blog.alegra.com/mexico/que-es-certifica/" mx
 */
import { loadEnv, getGscAccessToken } from '../src/auth.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';

loadEnv();

const url = process.argv[2] ?? 'https://blog.alegra.com/mexico/que-es-certifica/';
const marketId = process.argv[3] ?? 'mx';
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);

const now = new Date();
const actual = windowEndingAt(reportingCutoff(now, 3), 28);
const previo = windowEndingAt(reportingCutoff(new Date(actual.start), 1), 28);

const { token } = await getGscAccessToken(now);

const traer = async (window: typeof actual) => {
  const r = await querySearchAnalytics({
    accessToken: token,
    siteUrl: market.gscProperty,
    window,
    dimensions: ['page', 'query'],
    pageContains: market.basePath || '/',
    rowLimit: 25_000,
    maxRows: 50_000,
  });
  if (!r.ok) throw new Error(r.error);
  return r.rows.filter((x) => x.page === url);
};

const [hoy, antes] = await Promise.all([traer(actual), traer(previo)]);
const previa = new Map(antes.map((r) => [r.query ?? '', r]));

const tot = (rows: typeof hoy) =>
  rows.reduce((a, r) => ({ clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions }), { clicks: 0, impressions: 0 });

const tHoy = tot(hoy);
const tAntes = tot(antes);
const ctrEsperado = (pos: number): number =>
  pos <= 1 ? 0.28 : pos <= 2 ? 0.15 : pos <= 3 ? 0.11 : pos <= 5 ? 0.07 : pos <= 10 ? 0.035 : pos <= 15 ? 0.015 : 0.005;

console.log(`AUDITORÍA · ${marketId.toUpperCase()} · ${url}`);
console.log(`ventana actual ${actual.start} → ${actual.end} · anterior ${previo.start} → ${previo.end}`);
console.log('');
console.log(`TOTAL  clics ${tHoy.clicks} (antes ${tAntes.clicks}) · impresiones ${tHoy.impressions.toLocaleString('es-MX')} (antes ${tAntes.impressions.toLocaleString('es-MX')})`);
console.log('');
console.log('consulta                                     clics  impres.   ctr   pos   Δimp   Δpos  ctrEsp');
console.log('─'.repeat(104));

const ordenadas = [...hoy].sort((a, b) => b.impressions - a.impressions).slice(0, 12);
for (const r of ordenadas) {
  const p = previa.get(r.query ?? '');
  const dImp = p ? r.impressions - p.impressions : null;
  const dPos = p ? Number((p.position - r.position).toFixed(1)) : null;
  const q = (r.query ?? '').slice(0, 42).padEnd(42);
  console.log(
    `${q} ${String(r.clicks).padStart(6)} ${String(r.impressions).padStart(8)} ${(r.ctr * 100).toFixed(2).padStart(6)}% ${r.position.toFixed(1).padStart(5)} ${(dImp === null ? '—' : String(dImp)).padStart(6)} ${(dPos === null ? '—' : String(dPos)).padStart(6)} ${(ctrEsperado(r.position) * 100).toFixed(1).padStart(6)}%`,
  );
}

console.log('');
console.log(`consultas distintas: ${hoy.length} · con al menos 500 impresiones: ${hoy.filter((r) => r.impressions >= 500).length}`);
const quickWins = hoy.filter((r) => r.position >= 4 && r.position <= 15 && r.impressions >= 500 && r.ctr < ctrEsperado(r.position) * 0.7);
console.log(`candidatas a quick win (pos 4-15, ≥500 imp, CTR < 70 % del esperado): ${quickWins.length}`);
for (const r of quickWins.slice(0, 5)) console.log(`   · ${r.query} · pos ${r.position.toFixed(1)} · CTR ${(r.ctr * 100).toFixed(2)} % vs ${(ctrEsperado(r.position) * 100).toFixed(1)} % esperado`);
