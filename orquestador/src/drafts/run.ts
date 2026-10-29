/**
 * Ejecuta la generación de un borrador a partir de una alerta real y guarda el
 * HTML y los metadatos. No escribe en WordPress: eso lo decide otro paso.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Market } from '../core/types.ts';
import type { AlertasResult, ScoredAlert } from '../pipeline/alertas.ts';
import { llmConfigFromEnv, type LlmConfig } from '../llm/client.ts';
import { findLatestReport, pickAlert } from '../llm/run.ts';
import { generateDraft, type DraftRequest } from './generate.ts';

export type DraftRun = {
  html: string;
  htmlPath: string;
  metaPath: string;
  alert: ScoredAlert;
  attempts: number;
  metrics: Record<string, number>;
  warnings: string[];
};

function slugOf(url: string): string {
  return new URL(url).pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9-]+/gi, '-').slice(0, 60);
}

export async function runDraftFromReport(opts: {
  market: Market;
  reportDir: string;
  briefDir: string;
  outDir: string;
  url?: string;
  /** URL de la fuente oficial, si se quiere nota fiscal con enlace. */
  sourceUrl?: string;
  sourceTitle?: string;
  /** Artículo publicado que se interviene: el texto no puede encoger. */
  baseline?: { title: string; words: number; h2: number; h3: number; excerpt: string };
  cfg?: LlmConfig;
  log?: (m: string) => void;
}): Promise<DraftRun> {
  const log = opts.log ?? (() => {});
  const cfg = opts.cfg ?? llmConfigFromEnv();

  const result = JSON.parse(readFileSync(findLatestReport(opts.reportDir, opts.market.id), 'utf8')) as AlertasResult;
  const alert = pickAlert(result, opts.url);

  // Enlaces internos posibles: las demás URLs reales del mismo mercado.
  const internalUrls = result.alerts
    .filter((a) => a.url !== alert.url)
    .slice(0, 10)
    .map((a) => ({ url: a.url, title: slugOf(a.url).replace(/-/g, ' ') }));

  const briefPath = join(opts.briefDir, `${opts.market.id}-${slugOf(alert.url)}.md`);
  const briefMarkdown = existsSync(briefPath) ? readFileSync(briefPath, 'utf8') : undefined;

  const req: DraftRequest = {
    market: opts.market,
    alert,
    internalUrls,
    officialSourceNames: opts.market.officialSources,
    // Verificado: /<mercado>/descargables/ responde 200 en los seis mercados.
    leadMagnetUrl: `https://${opts.market.host}${opts.market.basePath}descargables/`,
    ...(briefMarkdown ? { briefMarkdown } : {}),
    ...(opts.baseline ? { baseline: opts.baseline } : {}),
    ...(opts.sourceUrl ? { officialSource: { url: opts.sourceUrl, title: opts.sourceTitle ?? new URL(opts.sourceUrl).host } } : {}),
  };

  log(`  alerta: ${alert.kind} · ${alert.url}`);
  log(`  brief:  ${briefMarkdown ? briefPath : '(no hay: se escribe solo con la evidencia)'}`);
  log(`  alias:  ${cfg.alias}`);

  const res = await generateDraft(cfg, req);

  if (!res.ok) {
    throw new Error(`No se pudo generar un borrador válido: ${res.error}`);
  }

  mkdirSync(opts.outDir, { recursive: true });
  const base = `${opts.market.id}-${slugOf(alert.url)}`;
  const htmlPath = join(opts.outDir, `${base}.html`);
  const metaPath = join(opts.outDir, `${base}.json`);

  writeFileSync(htmlPath, res.html!, 'utf8');
  writeFileSync(
    metaPath,
    JSON.stringify(
      {
        market: opts.market.id,
        url: alert.url,
        alertKind: alert.kind,
        attempts: res.attempts,
        generatedAt: new Date().toISOString(),
        alias: cfg.alias,
        content: res.content,
        validation: res.validation,
      },
      null,
      2,
    ),
    'utf8',
  );

  const m = res.validation!.metrics;
  log(`  intentos: ${res.attempts} · ${m.words} palabras · ${m.h2} H2 · ${m.h3} H3 · ${m.components} componentes · ${m.internalLinks} enlaces internos`);
  log(`  densidad keyword: ${m.keywordDensity}% (${m.primaryOccurrences} apariciones)`);

  return {
    html: res.html!,
    htmlPath,
    metaPath,
    alert,
    attempts: res.attempts,
    metrics: {
      words: m.words,
      h2: m.h2,
      h3: m.h3,
      components: m.components,
      internalLinks: m.internalLinks,
      keywordDensity: m.keywordDensity,
    },
    warnings: res.validation!.warnings,
  };
}
