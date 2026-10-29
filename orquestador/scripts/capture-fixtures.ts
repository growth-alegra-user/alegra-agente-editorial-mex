#!/usr/bin/env node
/**
 * Captura fixtures reales de GSC para pruebas offline.
 *
 * Escribe test/fixtures/<market>/{current,previous}.json.
 * Se ejecuta a mano; las pruebas nunca llaman a la API.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { previousWindow, reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { getAccessToken, loadServiceAccount, querySearchAnalytics } from '../src/connectors/gsc.ts';

const ROOT = resolve(import.meta.dirname, '..');

function arg(name: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
}

async function main(): Promise<void> {
  const marketId = arg('market', 'mx');
  const days = Number(arg('days', '28'));
  const nowArg = arg('now', '');
  const now = nowArg ? new Date(`${nowArg}T12:00:00Z`) : new Date();

  const { markets, errors } = loadMarkets(join(ROOT, 'config', 'markets'));
  if (errors.length > 0) console.error(errors.map((e) => `${e.file}: ${e.message}`).join('\n'));
  const market = getMarket(markets, marketId);

  const saPath = process.env.GSC_SA_PATH;
  if (!saPath) throw new Error('Falta GSC_SA_PATH');

  const cutoff = reportingCutoff(now);
  const cur = windowEndingAt(cutoff, days);
  const prev = previousWindow(cur);

  const sa = loadServiceAccount(saPath);
  const token = await getAccessToken(sa, now);

  const outDir = join(ROOT, 'test', 'fixtures', marketId);
  mkdirSync(outDir, { recursive: true });

  for (const [label, w] of [['current', cur], ['previous', prev]] as const) {
    const res = await querySearchAnalytics({
      accessToken: token,
      siteUrl: market.gscProperty,
      window: w,
      dimensions: ['page'],
      pageContains: market.basePath || '/',
    });
    if (!res.ok) throw new Error(`GSC ${label}: ${res.error}`);
    const path = join(outDir, `${label}.json`);
    writeFileSync(path, JSON.stringify(res.rows, null, 2), 'utf8');
    console.log(`${label.padEnd(9)} ${w.start} → ${w.end}  ${res.rows.length} filas  → ${path}`);
  }
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
