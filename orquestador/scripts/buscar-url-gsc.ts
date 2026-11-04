/** Busca en GSC las URLs del mercado que contienen un texto. Solo lectura. */
import { loadEnv, getGscAccessToken } from '../src/auth.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';

loadEnv();
const texto = (process.argv[2] ?? 'certifica').toLowerCase();
const marketId = process.argv[3] ?? 'mx';
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const now = new Date();
const { token } = await getGscAccessToken(now);

const r = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window: windowEndingAt(reportingCutoff(now, 3), 28),
  dimensions: ['page'],
  pageContains: market.basePath || '/',
  rowLimit: 5000,
  maxRows: 5000,
});
if (!r.ok) throw new Error(r.error);
const hits = r.rows.filter((x) => (x.page ?? '').toLowerCase().includes(texto)).sort((a, b) => b.impressions - a.impressions);
console.log(`${r.rows.length} URLs en ${marketId} · ${hits.length} coinciden con «${texto}»`);
for (const h of hits.slice(0, 10)) console.log(`  ${String(h.impressions).padStart(7)} imp · ${String(h.clicks).padStart(5)} clics · ${h.page}`);
