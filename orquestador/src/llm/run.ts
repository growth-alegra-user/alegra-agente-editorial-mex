/**
 * Ejecuta la generación de un brief a partir del último reporte de un mercado.
 *
 * No vuelve a consultar GSC, GA4 ni DataForSEO: reutiliza el JSON que ya quedó
 * en `data/reportes/`, así un brief cuesta solo la llamada al modelo.
 */

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Market } from '../core/types.ts';
import type { AlertasResult, ScoredAlert } from '../pipeline/alertas.ts';
import { pct, round } from '../core/metrics.ts';
import { DECISION_LABEL } from '../core/scoring.ts';
import { generateBrief, type BriefResult } from './brief.ts';
import { llmConfigFromEnv, type LlmConfig } from './client.ts';

export function findLatestReport(reportDir: string, marketId: string): string {
  const files = readdirSync(reportDir)
    .filter((f) => f.startsWith(`${marketId}-`) && f.endsWith('.json'))
    .sort();
  const last = files[files.length - 1];
  if (!last) throw new Error(`No hay reportes de «${marketId}» en ${reportDir}. Corre primero: npm run alertas -- --market=${marketId}`);
  return join(reportDir, last);
}

export function pickAlert(result: AlertasResult, url?: string): ScoredAlert {
  if (url) {
    const found = result.alerts.find((a) => a.url === url || a.url.replace(/\/$/, '') === url.replace(/\/$/, ''));
    if (!found) throw new Error(`La URL no está en el reporte: ${url}`);
    return found;
  }
  const first = result.alerts[0];
  if (!first) throw new Error('El reporte no tiene alertas.');
  return first;
}

function slugOf(url: string): string {
  try {
    const p = new URL(url).pathname.replace(/^\/|\/$/g, '');
    return p.replace(/[^a-z0-9-]+/gi, '-').slice(0, 60);
  } catch {
    return 'brief';
  }
}

export function renderBrief(market: Market, alert: ScoredAlert, res: BriefResult): string {
  const b = res.brief!;
  const out: string[] = [];

  out.push(`# Brief editorial — ${market.countryCode}`);
  out.push('');
  out.push(`**URL:** ${alert.url}`);
  out.push(`**Señal:** ${alert.kind} · severidad ${alert.severity} · prioridad ${alert.score.band} (${alert.score.score}/100)`);
  out.push(`**Acción del motor:** ${DECISION_LABEL[alert.action]}`);
  out.push(`**Modelo:** ${res.llm.model ?? '—'} · nivel high · ${res.llm.latencyMs} ms`);
  if (res.llm.usage) {
    out.push(`**Tokens:** ${res.llm.usage.promptTokens} entrada / ${res.llm.usage.completionTokens} salida`);
  }
  out.push('');

  out.push('## Evidencia usada');
  out.push('');
  for (const e of res.evidence) out.push(`- \`${e.id}\` — **${e.label}:** ${e.value}`);
  out.push('');

  out.push('## Lectura');
  out.push('');
  out.push(`- **Intención:** ${b.intent}`);
  out.push(`- **Temporalidad:** ${b.temporality}`);
  out.push(`- **Commodity:** ${b.commodityAssessment}`);
  out.push(`- **Tipo recomendado:** ${b.recommendedType} · confianza del modelo ${Math.round(b.confidence * 100)}%`);
  out.push('');

  out.push('### Causas (cada una cita su evidencia)');
  out.push('');
  for (const c of b.causes) out.push(`- ${c.claim}  \n  _evidencia: ${c.evidenceIds.map((i) => `\`${i}\``).join(', ')}_`);
  out.push('');

  if (res.rejectedClaims.length > 0) {
    out.push(`> **${res.rejectedClaims.length} afirmación(es) descartada(s)** por no citar evidencia verificable. No llegaron al brief.`);
    out.push('');
  }

  if (b.outline.length > 0) {
    out.push('## Estructura propuesta');
    out.push('');
    for (const h of b.outline) out.push(`- **${h.h2}** — ${h.purpose}`);
    out.push('');
  }

  if (b.faqs.length > 0) {
    out.push('## Preguntas a responder (AEO)');
    out.push('');
    for (const f of b.faqs) out.push(`- ${f}`);
    out.push('');
  }

  if (b.leadMagnet) {
    out.push(`## Activo diferencial`);
    out.push('');
    out.push(b.leadMagnet);
    out.push('');
  }

  if (b.kpis.length > 0) {
    out.push('## KPI y revisión');
    out.push('');
    for (const k of b.kpis) out.push(`- ${k}`);
    out.push('');
  }

  if (b.risks.length > 0) {
    out.push('## Riesgos');
    out.push('');
    for (const r of b.risks) out.push(`- ${r}`);
    out.push('');
  }

  if (b.missingData.length > 0) {
    out.push('## Datos que faltan');
    out.push('');
    for (const m of b.missingData) out.push(`- ${m}`);
    out.push('');
  }

  out.push('---');
  out.push('');
  out.push(
    `_Generado por el agente con alias \`${process.env.EDITORIAL_MODEL_ALIAS ?? 'editorial-core'}\`. Ninguna cifra de este brief proviene del modelo: todas vienen del reporte determinista. No se ejecutó ninguna acción sobre el blog._`,
  );

  return out.join('\n');
}

export type BriefRun = {
  markdown: string;
  path: string;
  alert: ScoredAlert;
  result: BriefResult;
};

export async function runBriefFromReport(opts: {
  market: Market;
  reportDir: string;
  briefDir: string;
  url?: string;
  cfg?: LlmConfig;
  log?: (m: string) => void;
}): Promise<BriefRun> {
  const log = opts.log ?? (() => {});
  const cfg = opts.cfg ?? llmConfigFromEnv();
  const reportPath = findLatestReport(opts.reportDir, opts.market.id);
  const result = JSON.parse(readFileSync(reportPath, 'utf8')) as AlertasResult;

  const alert = pickAlert(result, opts.url);
  log(`  reporte: ${reportPath}`);
  log(`  alerta:  ${alert.kind} · ${alert.url}`);
  log(`  alias:   ${cfg.alias}`);

  const res = await generateBrief(cfg, alert, opts.market);
  if (!res.ok) {
    throw new Error(`No se pudo generar el brief: ${res.error}`);
  }

  const markdown = renderBrief(opts.market, alert, res);
  mkdirSync(opts.briefDir, { recursive: true });
  const path = join(opts.briefDir, `${opts.market.id}-${slugOf(alert.url)}.md`);
  writeFileSync(path, markdown, 'utf8');

  log(
    `  modelo:  ${res.llm.model ?? '—'} · ${res.llm.latencyMs} ms · ${res.llm.usage?.promptTokens ?? 0}/${res.llm.usage?.completionTokens ?? 0} tokens`,
  );
  if (res.rejectedClaims.length > 0) log(`  descartadas: ${res.rejectedClaims.length} afirmaciones sin evidencia`);

  return { markdown, path, alert, result: res };
}
