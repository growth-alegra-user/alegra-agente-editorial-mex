#!/usr/bin/env node
/**
 * Prueba el conector GA4 contra un mercado real, sin tocar el resto del pipeline.
 * Uso: node scripts/probe-ga4.ts <propertyId> <marketId> [host] [prefix]
 */

import { loadEnv, serviceAccountPath } from '../src/auth.ts';
import { getAccessToken, loadServiceAccount, SCOPE_GA4 } from '../src/connectors/gsc.ts';
import { fetchMarketSessions } from '../src/connectors/ga4.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';

async function main(): Promise<void> {
  loadEnv();
  const propertyId = process.argv[2] ?? '337862810';
  const host = process.argv[3] ?? 'blog.alegra.com';
  const prefix = process.argv[4] ?? '/mexico';

  const now = new Date();
  const win = windowEndingAt(reportingCutoff(now), 28);
  const sa = loadServiceAccount(serviceAccountPath());
  const token = await getAccessToken(sa, now, SCOPE_GA4);

  console.log(`Propiedad ${propertyId} · ${host}${prefix} · ${win.start} → ${win.end}`);
  const r = await fetchMarketSessions({ accessToken: token, propertyId, host, pathPrefix: prefix, window: win });

  if (!r.ok) {
    console.log(`✖ ${r.httpStatus ?? ''} ${r.error}`);
    return;
  }

  console.log(`Sesiones: ${r.sessions.toLocaleString('es-MX')}`);
  console.log(`Sesiones con interacción: ${r.engagedSessions.toLocaleString('es-MX')}`);
  console.log(`Tasa de interacción: ${(r.engagementRate * 100).toFixed(1)}%`);
  console.log(`Páginas con datos: ${r.pageCount}`);
  console.log('\nTop 5 páginas por sesiones:');
  [...r.pages.values()]
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 5)
    .forEach((p) => console.log(`  ${String(p.sessions).padStart(7)} ses · ${p.pagePath}`));
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
