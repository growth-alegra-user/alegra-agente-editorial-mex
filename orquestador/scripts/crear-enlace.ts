#!/usr/bin/env node
/**
 * Genera un enlace de aprobación para una alerta del último reporte de un
 * mercado. Sirve para probar el circuito sin esperar a que salga por el canal.
 *
 * Uso: node scripts/crear-enlace.ts --market=do [--index=0]
 */

import { readFileSync, existsSync } from 'node:fs';
import { approvalLink } from '../src/approvals/links.ts';
import { buildPlan, draftSlugFor } from '../src/notify.ts';
import { findLatestReport } from '../src/llm/run.ts';
import type { AlertasResult } from '../src/pipeline/alertas.ts';

function loadEnv(): void {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m || !m[1]) continue;
    let v = m[2] ?? '';
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, def?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};

const marketId = get('market', 'mx')!;
const index = Number(get('index', '0'));

const secret = process.env.APP_SECRET;
const base = process.env.APPROVAL_BASE_URL;
if (!secret || !base) {
  console.error('Falta APP_SECRET o APPROVAL_BASE_URL en .env');
  process.exit(1);
}

const report = JSON.parse(readFileSync(findLatestReport('data/reportes', marketId), 'utf8')) as AlertasResult;
const alert = report.alerts[index];
if (!alert) {
  console.error(`El reporte de ${marketId} no tiene alerta en la posición ${index}`);
  process.exit(1);
}

const link = approvalLink(
  base,
  secret,
  { marketId, url: alert.url, action: alert.action },
  'data/aprobaciones/pendientes.jsonl',
  (() => {
    const plan = buildPlan(marketId, alert, 'data/borradores');
    const base = draftSlugFor(marketId, alert.url);
    return {
      plan: plan.changes.map((c) => `${c.field}: ${c.to}`),
      invariants: plan.invariants,
      ...(existsSync(`data/borradores/${base}.html`) ? { draftSlug: base } : {}),
    };
  })(),
);

console.log(`mercado : ${marketId}`);
console.log(`alerta  : ${alert.kind} · ${alert.score.score}/100 · ${alert.action}`);
console.log(`URL     : ${alert.url}`);
console.log(`caduca  : ${link.expiresAt}`);
console.log('');
console.log(link.url);
