/** ¿Hay acceso a Search Console de Siempre al Día? Sin tokens: solo GSC. */
import { loadEnv, getGscAccessToken } from '../src/auth.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';

loadEnv();
const now = new Date();
const { token } = await getGscAccessToken(now);
const window = windowEndingAt(reportingCutoff(now, 3), 7);

for (const site of ['sc-domain:siemprealdia.co', 'sc-domain:alegra.com']) {
  const r = await querySearchAnalytics({
    accessToken: token,
    siteUrl: site,
    window,
    dimensions: ['page'],
    rowLimit: 5,
    maxRows: 5,
  });
  if (!r.ok) {
    console.log(`${site} → ERROR: ${(r.error ?? '').slice(0, 120)}`);
    continue;
  }
  console.log(`${site} → ${r.rows.length} fila(s)`);
  for (const row of r.rows.slice(0, 3)) console.log(`   ${row.impressions} imp · ${row.page}`);
}
