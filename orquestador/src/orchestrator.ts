/**
 * Orquestador multipaís.
 *
 * No tiene criterio editorial: despacha ejecutores de mercado, reparte un
 * presupuesto, agrega resultados y arma un backlog único. Cada mercado corre
 * en su propia instancia con su propio contexto: nada se comparte entre países
 * salvo la lista de consultas repetidas, que es información, no dato mezclado.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AlertKind, Market, Severity } from './core/types.ts';
import { round } from './core/metrics.ts';
import { canonicalizeUrl } from './core/url-market.ts';
import { DECISION_LABEL } from './core/scoring.ts';
import { runMarket, SHORTLIST, type Budget, type MarketRun, type RunMarketDeps } from './run-market.ts';
import type { AlertasResult, ScoredAlert } from './pipeline/alertas.ts';

/** Esfuerzo declarado por tipo de intervención. 1 = tocar sólo el empaquetado. */
export const EFFORT: Record<AlertKind, number> = {
  CTR_COLLAPSE: 1,
  IMPRESSION_LOSS: 1,
  QUICK_WIN: 1.5,
  POSITION_DROP: 2,
  THIN_TRACTION: 2,
};

export const EFFORT_LABEL: Record<number, string> = {
  1: 'bajo',
  1.5: 'bajo-medio',
  2: 'medio',
};

export function urgencyOf(severity: Severity): number {
  return severity === 'ROJO' ? 3 : severity === 'AMARILLO' ? 2 : 1;
}

/**
 * Prioridad multipaís = impacto × urgencia ÷ esfuerzo.
 * Es la fórmula que ya usaba la automatización; aquí queda como código.
 */
export function priorityScore(alert: ScoredAlert): number {
  const effort = EFFORT[alert.kind] ?? 2;
  return round((alert.score.score / 100) * urgencyOf(alert.severity) / effort, 2);
}

export type PriorityItem = {
  priority: number;
  marketId: string;
  countryCode: string;
  alert: ScoredAlert;
  effort: number;
};

export type SharedQuery = { query: string; markets: string[]; volume: number | null };

export type OrchestratorResult = {
  runs: MarketRun[];
  failures: Array<{ marketId: string; error: string }>;
  skipped: Market[];
  totalCostUsd: number;
  semaforo: Severity;
  alertsTotal: number;
  priority: PriorityItem[];
  sharedQueries: SharedQuery[];
};

export type OrchestratorOptions = {
  markets: Market[];
  skipped: Market[];
  now: Date;
  days: number;
  offline: boolean;
  noDfs: boolean;
  serpN: number;
  concurrency: number;
  budgetUsd: number | null;
  outDir: string;
  log: (msg: string) => void;
  deps: Pick<RunMarketDeps, 'accessToken' | 'ga4Token' | 'creds'>;
};

/** Ejecuta los mercados con concurrencia acotada. */
export async function orchestrate(opts: OrchestratorOptions): Promise<OrchestratorResult> {
  const budget: Budget | null = opts.budgetUsd === null ? null : { remaining: opts.budgetUsd };
  const runs: MarketRun[] = [];
  const failures: Array<{ marketId: string; error: string }> = [];

  const queue = [...opts.markets];
  const workers = Math.max(1, Math.min(opts.concurrency, queue.length || 1));

  const worker = async (): Promise<void> => {
    for (;;) {
      const market = queue.shift();
      if (!market) return;
      try {
        const run = await runMarket(market, {
          now: opts.now,
          days: opts.days,
          offline: opts.offline,
          noDfs: opts.noDfs,
          serpN: opts.serpN,
          accessToken: opts.deps.accessToken,
          ga4Token: opts.deps.ga4Token,
          creds: opts.deps.creds,
          budget,
          outDir: opts.outDir,
          log: opts.log,
        });
        runs.push(run);
      } catch (err) {
        // Un mercado que falla no tumba la corrida de los demás.
        failures.push({ marketId: market.id, error: (err as Error).message });
        opts.log(`  ${market.id}: FALLÓ — ${(err as Error).message}`);
      }
    }
  };

  await Promise.all(Array.from({ length: workers }, () => worker()));

  runs.sort((a, b) => a.market.id.localeCompare(b.market.id));

  const semaforo: Severity = runs.some((r) => r.result.semaforo === 'ROJO')
    ? 'ROJO'
    : runs.some((r) => r.result.semaforo === 'AMARILLO')
      ? 'AMARILLO'
      : 'VERDE';

  return {
    runs,
    failures,
    skipped: opts.skipped,
    totalCostUsd: round(runs.reduce((a, r) => a + r.costUsd, 0), 4),
    semaforo,
    alertsTotal: runs.reduce((a, r) => a + r.result.alerts.length, 0),
    priority: buildPriority(runs),
    sharedQueries: findSharedQueries(runs),
  };
}

export function buildPriority(runs: MarketRun[]): PriorityItem[] {
  const items: PriorityItem[] = [];
  const seen = new Set<string>();

  for (const run of runs) {
    for (const alert of run.result.alerts) {
      // Una página puede disparar varias señales; en el backlog va una vez.
      const key = `${run.market.id}:${canonicalizeUrl(alert.url)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        priority: priorityScore(alert),
        marketId: run.market.id,
        countryCode: run.market.countryCode,
        alert,
        effort: EFFORT[alert.kind] ?? 2,
      });
    }
  }
  return items
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.alert.score.score - a.alert.score.score;
    })
    .slice(0, 12);
}

/**
 * Consultas que aparecen como principales en más de un país. No son
 * canibalización (son mercados distintos), pero permiten producir en lote.
 */
export function findSharedQueries(runs: MarketRun[]): SharedQuery[] {
  const byQuery = new Map<string, { markets: string[]; volume: number | null }>();
  for (const run of runs) {
    for (const alert of run.result.alerts) {
      const q = alert.demand?.primaryQuery;
      if (!q) continue;
      const key = q.toLowerCase().trim();
      const known = byQuery.get(key) ?? { markets: [], volume: alert.demand?.volume ?? null };
      if (!known.markets.includes(run.market.id)) known.markets.push(run.market.id);
      byQuery.set(key, known);
    }
  }
  return [...byQuery.entries()]
    .filter(([, v]) => v.markets.length > 1)
    .map(([query, v]) => ({ query, markets: v.markets.sort(), volume: v.volume }))
    .sort((a, b) => b.markets.length - a.markets.length);
}

const SEMAFORO_EMOJI: Record<string, string> = { ROJO: '🔴', AMARILLO: '🟡', VERDE: '🟢' };

const KIND_LABEL: Record<string, string> = {
  CTR_COLLAPSE: 'CTR roto',
  POSITION_DROP: 'Caída de posición',
  IMPRESSION_LOSS: 'Pérdida de clics',
  QUICK_WIN: 'Quick win',
  THIN_TRACTION: 'Sin tracción',
};

function shortPath(url: string, max = 48): string {
  try {
    const p = new URL(url).pathname;
    return p.length > max ? `${p.slice(0, max - 1)}…` : p;
  } catch {
    return url.slice(0, max);
  }
}

export function renderConsolidated(o: OrchestratorResult, windows: { current: string; previous: string }, generatedAt: Date): string {
  const out: string[] = [];
  const d = (v: number | null) => (v === null ? 's/d' : `${v > 0 ? '+' : ''}${round(v * 100, 1)}%`);

  out.push('# Monitoreo SEO/AEO multipaís — Inteligencia Empresarial');
  out.push('');
  out.push(`**Generado:** ${generatedAt.toISOString()}`);
  out.push(`**Ventana:** ${windows.current} (comparada con ${windows.previous})`);
  out.push(
    `**Mercados corridos:** ${o.runs.map((r) => r.market.countryCode).join(' · ') || 'ninguno'}${
      o.skipped.length > 0 ? ` · **Fuera de este orquestador:** ${o.skipped.map((m) => m.countryCode).join(', ')}` : ''
    }`,
  );
  out.push(`**Costo de la corrida:** ${o.totalCostUsd.toFixed(4)} USD`);
  out.push('');

  out.push(`## ${SEMAFORO_EMOJI[o.semaforo] ?? ''} Semáforo global: ${o.semaforo}`);
  out.push('');
  out.push(`- Alertas en la lista corta: **${o.alertsTotal}**`);
  out.push(`- Mercados con datos: **${o.runs.length}**`);
  if (o.failures.length > 0) out.push(`- Mercados que fallaron: **${o.failures.length}**`);
  out.push('');

  out.push('## Resumen por mercado');
  out.push('');
  out.push('| País | Semáforo | Clics | Δ clics | Sesiones | Δ ses. | Con interacción | Tasa | Alertas | Costo |');
  out.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const run of o.runs) {
    const t = run.result.totals;
    const n = run.result.nsm;
    out.push(
      `| ${run.market.countryCode} | ${SEMAFORO_EMOJI[run.result.semaforo] ?? ''} | ${t.clicks.toLocaleString('es-MX')} | ${d(t.clicksDelta)} | ${
        n ? n.sessions.toLocaleString('es-MX') : '—'
      } | ${n ? d(n.sessionsDelta) : '—'} | ${n ? n.engagedSessions.toLocaleString('es-MX') : '—'} | ${
        n ? `${round(n.engagementRate * 100, 1)}%` : '—'
      } | ${run.result.alerts.length} | $${run.costUsd.toFixed(4)} |`,
    );
  }
  out.push('');

  out.push('### NSM satélite — sesiones con interacción vs periodo anterior');
  out.push('');
  out.push('La métrica de negocio de este orquestador. Los leads llegan después, por HubSpot. ');
  out.push('');
  out.push('| País | Con interacción | Δ | Tasa | Lectura |');
  out.push('|---|---|---|---|---|');
  for (const run of o.runs) {
    const n = run.result.nsm;
    if (!n) continue;
    const delta = n.engagedDelta;
    const lectura =
      delta === null
        ? 'sin comparación'
        : delta >= 0.05
          ? 'creciendo'
          : delta <= -0.05
            ? 'cayendo'
            : 'estable';
    out.push(
      `| ${run.market.countryCode} | ${n.engagedSessions.toLocaleString('es-MX')} | ${d(delta)} | ${round(n.engagementRate * 100, 1)}% | ${lectura} |`,
    );
  }
  out.push('');

  out.push('## Alertas por tipo');
  out.push('');
  const kinds = [...new Set(o.runs.flatMap((r) => Object.keys(r.result.countsByKind)))].sort();
  out.push(`| Tipo | ${o.runs.map((r) => r.market.countryCode).join(' | ')} |`);
  out.push(`|---|${o.runs.map(() => '---').join('|')}|`);
  for (const k of kinds) {
    out.push(
      `| ${KIND_LABEL[k] ?? k} | ${o.runs.map((r) => r.result.countsByKind[k] ?? 0).join(' | ')} |`,
    );
  }
  out.push('');

  out.push('## Backlog multipaís (máximo 12)');
  out.push('');
  out.push('Ordenado por **impacto × urgencia ÷ esfuerzo**.');
  out.push('');
  out.push('| # | País | Tipo | Ruta | Pos. | Vol/mes | Punt. | Prioridad | Esfuerzo | Acción |');
  out.push('|---|---|---|---|---|---|---|---|---|---|');
  o.priority.forEach((item, i) => {
    const a = item.alert;
    out.push(
      `| ${i + 1} | ${item.countryCode} | ${KIND_LABEL[a.kind] ?? a.kind} | \`${shortPath(a.url)}\` | ${round(a.current.position, 1)} | ${
        a.demand?.volume ? a.demand.volume.toLocaleString('es-MX') : '—'
      } | ${a.score.score} | **${item.priority}** | ${EFFORT_LABEL[item.effort] ?? item.effort} | ${DECISION_LABEL[a.action]} |`,
    );
  });
  out.push('');

  if (o.sharedQueries.length > 0) {
    out.push('## Consultas que se repiten entre mercados');
    out.push('');
    out.push('No es canibalización (son países distintos), pero permite producir en lote un solo activo y localizarlo.');
    out.push('');
    out.push('| Consulta | Mercados | Vol/mes |');
    out.push('|---|---|---|');
    for (const s of o.sharedQueries.slice(0, 10)) {
      out.push(
        `| \`${s.query}\` | ${s.markets.map((m) => m.toUpperCase()).join(', ')} | ${s.volume ? s.volume.toLocaleString('es-MX') : '—'} |`,
      );
    }
    out.push('');
  }

  if (o.failures.length > 0) {
    out.push('## Mercados que fallaron');
    out.push('');
    for (const f of o.failures) out.push(`- **${f.marketId}**: ${f.error}`);
    out.push('');
  }

  out.push('## Limitaciones declaradas');
  out.push('');
  const noGa4 = o.runs.filter((r) => r.market.ga4PropertyId === null).map((r) => r.market.countryCode);
  const noSerp = o.runs.filter((r) => !r.result.enrichment?.serpQueries).map((r) => r.market.countryCode);
  const conWp = o.runs.filter((r) => r.result.inventory).map((r) => r.market.countryCode);
  const sinWp = o.runs.filter((r) => !r.result.inventory).map((r) => r.market.countryCode);
  out.push(`- **GA4 sin conectar** en: ${noGa4.join(', ') || 'ninguno'}. Los leads no son verificables; cada alerta arrastra −3 de penalización.`);
  const wpLine =
    `- **WordPress:** inventario disponible en ${conWp.join(', ') || 'ningún mercado'}` +
    (sinWp.length > 0 ? `. Sin inventario en ${sinWp.join(', ')}: ahí no se detecta «sin tracción».` : '.');
  out.push(wpLine);
  out.push(`- **SERP no consultada** en: ${noSerp.join(', ') || 'ninguno'}. Sin SERP no hay criterio AEO en esos mercados.`);
  out.push('- Este reporte no ejecutó ninguna acción sobre los blogs. Todo es lectura.');
  out.push('');
  out.push('---');
  out.push('');
  out.push('_Ninguna cifra proviene de un modelo de lenguaje. El orquestador no interpreta: despacha, agrega y ordena._');

  return out.join('\n');
}

export function writeConsolidatedReport(
  o: OrchestratorResult,
  windows: { current: string; previous: string },
  outDir: string,
): string {
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, `multipais-${windows.current}.md`);
  writeFileSync(path, renderConsolidated(o, windows, new Date()), 'utf8');
  return path;
}
