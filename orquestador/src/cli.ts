#!/usr/bin/env node
/**
 * CLI del agente editorial.
 *
 *   node src/cli.ts mercados
 *   node src/cli.ts alertas --market=mx [--days=28] [--offline] [--no-dfs] [--serp=0]
 *   node src/cli.ts orquestar [--concurrency=3] [--budget=USD] [--serp=3] [--offline] [--no-dfs]
 *
 * Un solo motor (`runMarket`) sirve a los dos comandos. Antes había dos copias
 * del mismo pipeline (este archivo y run-market.ts): un arreglo aplicado a una
 * y no a la otra dejaba comportamientos distintos según el comando.
 */

import { join } from 'node:path';
import { getMarket, loadMarkets } from './markets.ts';
import { previousWindow, reportingCutoff, windowEndingAt } from './core/periods.ts';
import { readCredentials } from './connectors/dataforseo.ts';
import type { DfsCredentials } from './connectors/dataforseo.ts';
import { getGa4AccessToken, getGscAccessToken, loadEnv, ROOT } from './auth.ts';
import { runMarket } from './run-market.ts';
import { orchestrate, writeConsolidatedReport } from './orchestrator.ts';
import { runBriefFromReport } from './llm/run.ts';
import { notifyMarket } from './notify.ts';
import { createApprovalServer } from './approvals/server.ts';
import { runDraftFromReport } from './drafts/run.ts';
import { createPreviewServer } from './preview.ts';
import { fetchLivePost } from './drafts/intervene.ts';
import { countWords, extractHeadings, stripTags } from './drafts/seo.ts';
import { wpConfigFor } from './connectors/wordpress.ts';

const MARKETS_DIR = join(ROOT, 'config', 'markets');
const OUT_DIR = join(ROOT, 'data', 'reportes');
const APPROVAL_LOG = join(ROOT, 'data', 'aprobaciones', 'log.jsonl');
const APPROVAL_PENDING = join(ROOT, 'data', 'aprobaciones', 'pendientes.jsonl');

function arg(name: string, fallback?: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.split('=').slice(1).join('=');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0) {
    const next = process.argv[idx + 1];
    if (next && !next.startsWith('--')) return next;
  }
  return fallback;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

async function main(): Promise<void> {
  loadEnv();
  const cmd = process.argv[2];
  const { markets, inactive, errors } = loadMarkets(MARKETS_DIR);

  for (const e of errors) console.error(`⚠️  config ${e.file}: ${e.message}`);

  if (cmd === 'mercados') {
    for (const m of markets) {
      console.log(
        `${m.id}  ${m.countryCode}  ${m.host}${m.basePath || '/'}  ${m.locale}  ${m.currency}  ${m.timezone}  GA4=${m.ga4PropertyId ?? '—'}  DFS=${m.dfsLocation}`,
      );
    }
    for (const m of inactive) {
      console.log(`${m.id}  ${m.countryCode}  INACTIVO — ${m.notes ?? 'sin motivo declarado'}`);
    }
    return;
  }

  if (cmd === 'brief') {
    const market = getMarket(markets, arg('market', 'mx')!);
    console.log(`▶ Brief · ${market.id} (${market.countryCode})`);
    const url = arg('url');
    const run = await runBriefFromReport({
      market,
      reportDir: OUT_DIR,
      briefDir: join(ROOT, 'data', 'briefs'),
      ...(url ? { url } : {}),
      log: (m) => console.log(m),
    });
    console.log('');
    console.log(`✔ brief escrito: ${run.path}`);
    return;
  }

  if (cmd === 'borrador') {
    const market = getMarket(markets, arg('market', 'mx')!);
    console.log(`▶ Borrador · ${market.id} (${market.countryCode})`);

    // Con --slug se interviene una entrada publicada: se lee primero para fijar
    // el mínimo de extensión y conservar sus datos.
    let baseline: { title: string; words: number; h2: number; h3: number; excerpt: string } | undefined;
    let url = arg('url');
    const slugArg = arg('slug');

    if (slugArg) {
      const wpCfg = wpConfigFor(market);
      if (!wpCfg) {
        console.error('Sin credenciales de WordPress para leer la entrada.');
        process.exit(1);
      }
      const live = await fetchLivePost(wpCfg, slugArg, market.wpPostTypes);
      if (!live) {
        console.error(`No existe entrada publicada con slug «${slugArg}».`);
        process.exit(1);
      }
      const hs = extractHeadings(live.content);
      baseline = {
        title: stripTags(live.title),
        words: countWords(live.content),
        h2: hs.filter((h) => h.level === 2).length,
        h3: hs.filter((h) => h.level === 3).length,
        excerpt: stripTags(live.content).slice(0, 4500),
      };
      url = live.link;
      console.log(`  entrada viva: id ${live.id} · ${baseline.words} palabras · ${baseline.h2} H2 · ${baseline.h3} H3`);
    }

    const run = await runDraftFromReport({
      market,
      reportDir: OUT_DIR,
      briefDir: join(ROOT, 'data', 'briefs'),
      outDir: join(ROOT, 'data', 'borradores'),
      ...(url ? { url } : {}),
      ...(baseline ? { baseline } : {}),
      ...(arg('fuente') ? { sourceUrl: arg('fuente')! } : {}),
      ...(arg('fuente-titulo') ? { sourceTitle: arg('fuente-titulo')! } : {}),
      log: (m) => console.log(m),
    });
    console.log('');
    console.log(`✔ HTML:  ${run.htmlPath}`);
    console.log(`✔ meta:  ${run.metaPath}`);
    for (const w of run.warnings) console.log(`  ⚠ ${w}`);
    return;
  }

  if (cmd === 'diseno') {
    const port = Number(arg('port', process.env.PREVIEW_PORT ?? '4190'));
    const app = createPreviewServer({ dir: join(ROOT, 'data', 'borradores'), port });
    const real = await app.listen();
    console.log(`▶ Vista previa de borradores en http://localhost:${real}/`);
    console.log(`  sirviendo: ${join(ROOT, 'data', 'borradores')}`);
    return;
  }

  if (cmd === 'aprobaciones') {
    const secret = process.env.APP_SECRET;
    if (!secret) {
      console.error('Falta APP_SECRET (≥16 caracteres) para firmar los enlaces de aprobación.');
      process.exit(1);
    }
    const port = Number(process.env.APPROVAL_PORT ?? '4180');
    const aprob = createApprovalServer({
      secret,
      logPath: APPROVAL_LOG,
      pendingPath: APPROVAL_PENDING,
      draftsDir: join(ROOT, 'data', 'borradores'),
      port,
      defaultActor: process.env.APPROVAL_ACTOR ?? 'fernanda',
    });
    const real = await aprob.listen();
    console.log(`▶ Servicio de aprobación escuchando en el puerto ${real}`);
    console.log(`  registro: ${APPROVAL_LOG}`);
    console.log(`  base pública configurada: ${process.env.APPROVAL_BASE_URL ?? '(ninguna)'}`);
    return;
  }

  if (cmd === 'notificar') {
    const webhookUrl = process.env.GCHAT_WEBHOOK_URL;
    if (!webhookUrl) {
      console.error('Falta GCHAT_WEBHOOK_URL (webhook del canal de Google Chat).');
      process.exit(1);
    }
    const which = arg('market', 'mx')!;
    const top = Number(arg('top', '5'));
    const ids =
      which === 'all'
        ? markets.filter((m) => m.active !== false).map((m) => m.id)
        : [which];

    let fallos = 0;
    // Con APP_SECRET y APPROVAL_BASE_URL cada alerta lleva su botón firmado.
    const secret = process.env.APP_SECRET;
    const base = process.env.APPROVAL_BASE_URL;
    const approval = secret && base ? { baseUrl: base, secret, pendingPath: APPROVAL_PENDING } : undefined;
    if (!approval) {
      console.log('  (sin botones de aprobación: falta APP_SECRET o APPROVAL_BASE_URL)');
    }

    for (const id of ids) {
      const market = getMarket(markets, id);
      console.log(`▶ Canal · ${market.id} (${market.countryCode})`);
      const r = await notifyMarket({
        market,
        webhookUrl,
        reportDir: OUT_DIR,
        briefDir: join(ROOT, 'data', 'briefs'),
        draftDir: join(ROOT, 'data', 'borradores'),
        top,
        digest: arg('digest', 'si') !== 'no',
        generate: Number(arg('generar', '0')),
        ...(approval ? { approval } : {}),
        log: (m) => console.log(m),
      });
      console.log(`  → ${r.postedBriefs} brief(s) · ${r.errors.length} error(es)`);
      fallos += r.errors.length;
    }
    if (fallos > 0) process.exit(1);
    return;
  }

  if (cmd !== 'alertas' && cmd !== 'orquestar') {
    console.error('Uso: node src/cli.ts <mercados|alertas|orquestar|brief|notificar> [opciones]');
    process.exit(2);
  }

  const days = Number(arg('days', '28'));
  const offline = flag('offline');
  const noDfs = flag('no-dfs');
  const serpN = Number(arg('serp', '3'));
  const nowArg = arg('now');
  const now = nowArg ? new Date(`${nowArg}T12:00:00Z`) : new Date();

  const cutoff = reportingCutoff(now);
  const cur = windowEndingAt(cutoff, days);
  const prev = previousWindow(cur);

  let accessToken: string | null = null;
  let ga4Token: string | null = null;

  if (!offline) {
    const gsc = await getGscAccessToken(now);
    accessToken = gsc.token;
    console.log(`  cuenta de servicio: ${gsc.email}`);
    try {
      ga4Token = await getGa4AccessToken(now);
    } catch (err) {
      console.log(`  GA4 no disponible: ${(err as Error).message}`);
    }
  }

  let creds: DfsCredentials | null = null;
  if (!noDfs && !offline) {
    try {
      creds = readCredentials();
    } catch (err) {
      console.log(`  DataForSEO no disponible: ${(err as Error).message}`);
    }
  }

  if (cmd === 'alertas') {
    const market = getMarket(markets, arg('market', 'mx')!);
    console.log(`▶ Mercado ${market.id} (${market.countryCode})`);
    console.log(`  ventana ${cur.start} → ${cur.end} (vs ${prev.start} → ${prev.end})`);

    const run = await runMarket(market, {
      now,
      days,
      offline,
      noDfs,
      serpN,
      accessToken,
      ga4Token,
      creds,
      budget: null,
      outDir: OUT_DIR,
      log: (m) => console.log(m),
    });

    console.log('');
    console.log(`${run.result.semaforo} · ${run.result.alerts.length} alertas · $${run.costUsd.toFixed(4)}`);
    console.log(`  reporte: ${run.mdPath}`);
    console.log(`  datos:   ${run.jsonPath}`);
    return;
  }

  const concurrency = Number(arg('concurrency', '3'));
  const budgetArg = arg('budget');
  const budgetUsd = budgetArg ? Number(budgetArg) : null;

  console.log(
    `▶ Orquestador · ${markets.length} mercados activos${inactive.length > 0 ? ` · ${inactive.length} inactivo(s)` : ''}`,
  );
  console.log(`  ventana ${cur.start} → ${cur.end} (vs ${prev.start} → ${prev.end})`);
  console.log(`  concurrencia ${concurrency} · presupuesto ${budgetUsd === null ? 'sin límite' : `$${budgetUsd}`}`);

  const orch = await orchestrate({
    markets,
    skipped: inactive,
    now,
    days,
    offline,
    noDfs,
    serpN,
    concurrency,
    budgetUsd,
    outDir: OUT_DIR,
    log: (m) => console.log(m),
    deps: { accessToken, ga4Token, creds },
  });

  const path = writeConsolidatedReport(orch, { current: cur.end, previous: prev.end }, OUT_DIR);

  console.log('');
  console.log(
    `${orch.semaforo} · ${orch.runs.length} mercados · ${orch.alertsTotal} alertas · $${orch.totalCostUsd.toFixed(4)}`,
  );
  if (orch.failures.length > 0) console.log(`  fallaron: ${orch.failures.map((f) => f.marketId).join(', ')}`);
  console.log(`  reporte consolidado: ${path}`);
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
