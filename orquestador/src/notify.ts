/**
 * Publica en Google Chat el digest de alertas de un mercado y los briefs que se
 * pidan. Es el único punto del sistema que escribe fuera del equipo local, y
 * escribe en un canal, nunca en el blog.
 */

import type { Market } from './core/types.ts';
import type { AlertasResult, ScoredAlert } from './pipeline/alertas.ts';
import { pct, round } from './core/metrics.ts';
import { DECISION_LABEL } from './core/scoring.ts';
import { postCard, postText, splitForChat } from './connectors/gchat.ts';
import { approvalLink } from './approvals/links.ts';
import { planFromDraft, planFromDecision, type InterventionPlan } from './drafts/plan.ts';
import type { DraftContent } from './drafts/render.ts';
import { findLatestReport, runBriefFromReport } from './llm/run.ts';
import { llmConfigFromEnv } from './llm/client.ts';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const SIGNAL_LABEL: Record<string, string> = {
  CTR_COLLAPSE: 'CTR hundido',
  POSITION_DROP: 'caída de posición',
  IMPRESSION_LOSS: 'pérdida de impresiones',
  QUICK_WIN: 'oportunidad rápida',
  THIN_TRACTION: 'sin tracción',
};

export function signalLabel(kind: string): string {
  return SIGNAL_LABEL[kind] ?? kind;
}

/** Una línea por alerta, con lo que se puede verificar en GSC. */
export function alertLine(a: ScoredAlert): string {
  const parts = [
    `${pct(a.current.ctr)} CTR`,
    `pos ${round(a.current.position, 1)}`,
    `${a.current.impressions.toLocaleString('es-MX')} impr`,
    `${a.current.clicks.toLocaleString('es-MX')} clics`,
  ];
  if (a.demand?.volume !== null && a.demand?.volume !== undefined) {
    parts.push(`${a.demand.volume.toLocaleString('es-MX')} vol/mes`);
  }
  return `${signalLabel(a.kind)} · ${a.score.band} ${a.score.score}/100 · ${DECISION_LABEL[a.action]} — ${parts.join(' · ')}`;
}

function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname.replace(/^\/|\/$/g, '');
  } catch {
    return url;
  }
}

function truncar(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/**
 * Plan de intervención de una alerta: detallado si ya existe borrador, mínimo
 * si todavía no. Nunca incluye cambio de URL ni de slug.
 */
export function draftSlugFor(marketId: string, url: string): string {
  const slug = new URL(url).pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9-]+/gi, '-').slice(0, 60);
  return `${marketId}-${slug}`;
}

export function buildPlan(marketId: string, alert: ScoredAlert, draftDir?: string): InterventionPlan {
  if (draftDir) {
    const metaPath = join(draftDir, `${draftSlugFor(marketId, alert.url)}.json`);
    if (existsSync(metaPath)) {
      try {
        const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as { content?: DraftContent };
        if (meta.content) return planFromDraft(meta.content, alert.url);
      } catch {
        /* si el JSON está roto, se cae al plan mínimo */
      }
    }
  }
  return planFromDecision({
    url: alert.url,
    action: DECISION_LABEL[alert.action],
    signal: `${alert.kind} (${alert.severity}) · ${alert.score.score}/100`,
  });
}

export type NotifyResult = {
  digestOk: boolean;
  postedBriefs: number;
  errors: string[];
};

export async function notifyMarket(opts: {
  market: Market;
  webhookUrl: string;
  reportDir: string;
  briefDir: string;
  /** Carpeta de borradores, para leer el plan detallado si ya existe. */
  draftDir?: string;
  top?: number;
  /** false = publicar solo los briefs, sin la tarjeta de alertas. */
  digest?: boolean;
  /** Cuántas de las alertas principales generan brief si todavía no existe.
   * 0 = solo publicar los que ya están en disco.
   */
  generate?: number;
  /** Si viene, cada alerta lleva un botón y un enlace de aprobación. */
  approval?: { baseUrl: string; secret: string; pendingPath: string };
  marketHeadline?: string;
  log?: (m: string) => void;
}): Promise<NotifyResult> {
  const log = opts.log ?? (() => {});
  const top = opts.top ?? 5;
  const errors: string[] = [];

  const reportPath = findLatestReport(opts.reportDir, opts.market.id);
  const result = JSON.parse(readFileSync(reportPath, 'utf8')) as AlertasResult;
  const alerts = result.alerts.slice(0, top);

  const fallback = `Alertas ${opts.market.id.toUpperCase()}`;

  // Un enlace por alerta, creado UNA vez: se usa en la tarjeta y en el brief.
  const enlaces = new Map<string, string>();
  const planes = new Map<string, InterventionPlan>();
  if (opts.approval) {
    for (const a of alerts) {
      try {
        const plan = buildPlan(opts.market.id, a, opts.draftDir);
        planes.set(a.url, plan);
        const base = draftSlugFor(opts.market.id, a.url);
        const tieneBorrador = opts.draftDir ? existsSync(join(opts.draftDir, `${base}.html`)) : false;
        const link = approvalLink(
          opts.approval.baseUrl,
          opts.approval.secret,
          { marketId: opts.market.id, url: a.url, action: DECISION_LABEL[a.action] },
          opts.approval.pendingPath,
          {
            plan: plan.changes.map((c) => `${c.field}: ${c.to}`),
            invariants: plan.invariants,
            ...(tieneBorrador ? { draftSlug: base } : {}),
          },
        );
        enlaces.set(a.url, link.url);
      } catch (err) {
        errors.push(`enlace de aprobación (${shortUrl(a.url)}): ${(err as Error).message}`);
      }
    }
  }

  const sections = alerts.map((a, i) => {
    const enlace = enlaces.get(a.url);
    const plan = planes.get(a.url);
    const lineas = [alertLine(a)];

    // El plan completo va EN el chat: no hace falta abrir nada para revisarlo.
    if (plan) {
      lineas.push('Qué se va a tocar:');
      for (const c of plan.changes) lineas.push(`• ${truncar(c.field, 60)}: ${truncar(c.to, 150)}`);
      lineas.push('🔒 La URL y el slug no se tocan.');
    }
    if (enlace) lineas.push(`Ver el borrador y decidir: ${enlace}`);

    return {
      header: `${i + 1}. ${shortUrl(a.url)}`,
      lines: lineas,
      ...(enlace ? { button: { text: 'Revisar y aprobar', url: enlace } } : {}),
    };
  });

  const card = opts.digest === false
    ? { ok: true }
    : await postCard(opts.webhookUrl, {
        title: opts.marketHeadline ?? fallback,
        subtitle: `${alerts.length} de ${result.alerts.length} alertas · ${result.totals.clicks.toLocaleString('es-MX')} clics · ${result.totals.impressions.toLocaleString('es-MX')} impresiones`,
        sections: sections.length > 0 ? sections : [{ header: 'Sin alertas', lines: ['Ninguna alerta en la ventana.'] }],
        footer: `Solo diagnóstico: no se ejecutó ninguna acción sobre el blog. ${result.gaps.length > 0 ? `Datos faltantes: ${result.gaps.map((g) => g.source).join(', ')}.` : ''}${opts.approval ? ` Todas las pendientes: ${opts.approval.baseUrl.replace(/\/+$/, '')}/pendientes` : ''}`,
      });

  if (!card.ok) {
    errors.push(`digest: ${card.error ?? `HTTP ${card.httpStatus}`}`);
    log(`  ✖ digest: ${card.error}`);
  } else {
    log(`  ✔ digest publicado en ${card.spaceName ?? 'el canal'}`);
  }

  let postedBriefs = 0;
  const aGenerar = Math.min(opts.generate ?? 0, alerts.length);

  for (let idx = 0; idx < alerts.length; idx += 1) {
    const a = alerts[idx]!;
    const slug = new URL(a.url).pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9-]+/gi, '-').slice(0, 60);
    const path = join(opts.briefDir, `${opts.market.id}-${slug}.md`);

    // Si no hay brief y se pidió generar, se produce ahora (cuesta una llamada
    // al modelo). Si falla, el digest igual quedó publicado y el error se reporta.
    if (!existsSync(path) && idx < aGenerar) {
      try {
        log(`  · generando brief: ${shortUrl(a.url)}`);
        await runBriefFromReport({
          market: opts.market,
          reportDir: opts.reportDir,
          briefDir: opts.briefDir,
          url: a.url,
          cfg: llmConfigFromEnv(),
          log,
        });
      } catch (err) {
        const msg = `no se pudo generar el brief de ${shortUrl(a.url)}: ${(err as Error).message}`;
        errors.push(msg);
        log(`  ✖ ${msg}`);
        continue;
      }
    }

    if (!existsSync(path)) continue;

    const md = toChatText(readFileSync(path, 'utf8'));
    const chunks = splitForChat(md);
    const enlace = enlaces.get(a.url);
    for (let i = 0; i < chunks.length; i += 1) {
      const head = i === 0 ? `📄 *Brief — ${opts.market.countryCode}: ${shortUrl(a.url)}*\n\n` : '';
      // La aprobación va pegada al brief: quien lee el brief ve el botón ahí.
      const tail = i === chunks.length - 1 && enlace ? `\n\n👉 Aprobar o descartar: ${enlace}` : '';
      const res = await postText(opts.webhookUrl, head + chunks[i] + tail);
      const bad = res.find((r) => !r.ok);
      if (bad) {
        const msg = `brief ${shortUrl(a.url)} (trozo ${i + 1}/${chunks.length}): HTTP ${bad.httpStatus} ${bad.error}`;
        errors.push(msg);
        log(`  ✖ ${msg}`);
      }
    }
    postedBriefs += 1;
    log(`  ✔ brief publicado: ${shortUrl(a.url)}`);
  }

  return { digestOk: card.ok, postedBriefs, errors };
}

/**
 * Convierte el Markdown del brief al formato que Google Chat sí renderiza.
 * Chat usa *negrita* (un asterisco) y NO entiende `#` ni `**`.
 */
export function toChatText(md: string): string {
  return md
    .replace(/^### (.*)$/gm, '*$1*')
    .replace(/^## (.*)$/gm, '*$1*')
    .replace(/^# (.*)$/gm, '*$1*')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/^---$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
