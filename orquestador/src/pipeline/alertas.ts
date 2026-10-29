/**
 * Pipeline del modo ALERTAS.
 *
 * Orden estricto: filtrar país → unir periodos → detectar → puntuar.
 * Nada de este archivo llama a un modelo.
 */

import type { Alert, DataGap, GscRow, Market, Severity } from '../core/types.ts';
import { ctrOf, deltaPct, round, toMetrics } from '../core/metrics.ts';
import { classifyUrl, canonicalizeUrl } from '../core/url-market.ts';
import {
  detectCtrCollapse,
  detectImpressionLoss,
  detectPositionDrop,
  detectQuickWin,
  detectThinTraction,
  sortAlerts,
  type ArticleInfo,
  type PageSeries,
} from '../core/detectors.ts';
import { deriveCriteria, derivePenalties, resolveAction, scoreOpportunity, type DemandInfo, type EngagementInfo } from '../core/scoring.ts';
import type { ScoreResult, Decision, SerpSignal } from '../core/types.ts';

export type ExcludedUrl = { url: string; reason: string };

export type MarketTotals = {
  clicks: number;
  impressions: number;
  ctr: number;
  clicksDelta: number | null;
  impressionsDelta: number | null;
  pages: number;
  pagesPrevious: number;
};

export type ScoredAlert = Alert & {
  score: ScoreResult;
  action: Decision;
  demand?: DemandInfo;
  serp?: SerpSignal;
  engagement?: EngagementInfo;
};

export type AlertasResult = {
  market: Market;
  window: { current: { start: string; end: string }; previous: { start: string; end: string } };
  totals: MarketTotals;
  semaforo: Severity;
  alerts: ScoredAlert[];
  excluded: ExcludedUrl[];
  excludedTotal: number;
  /** Variantes de URL (http/https, www, query) consolidadas en una sola página. */
  mergedVariants: number;
  countsByKind: Record<string, number>;
  gaps: DataGap[];
  enrichment?: {
    source: string;
    keywords: number;
    withVolume: number;
    costUsd: number;
    serpQueries?: number;
    serpCostUsd?: number;
  };
  /** Inventario editorial de WordPress. */
  inventory?: { total: number; withAge: number };
  /** North Star Metric satélite del mercado (GA4). */
  nsm?: {
    sessions: number;
    engagedSessions: number;
    engagementRate: number;
    sessionsDelta: number | null;
    engagedDelta: number | null;
    pages: number;
  };
};

/** Acumulador de variantes de una misma página. */
type Acc = { page: string; bestImp: number; clicks: number; impressions: number; posWeighted: number };

const newAcc = (row: GscRow): Acc => ({
  page: row.page ?? '',
  bestImp: row.impressions,
  clicks: row.clicks,
  impressions: row.impressions,
  posWeighted: row.position * row.impressions,
});

const addToAcc = (acc: Acc, row: GscRow): void => {
  acc.clicks += row.clicks;
  acc.impressions += row.impressions;
  acc.posWeighted += row.position * row.impressions;
  if (row.impressions > acc.bestImp) {
    acc.bestImp = row.impressions;
    acc.page = row.page ?? acc.page;
  }
};

const accToRow = (acc: Acc): GscRow => ({
  page: acc.page,
  clicks: acc.clicks,
  impressions: acc.impressions,
  ctr: acc.impressions > 0 ? acc.clicks / acc.impressions : 0,
  position: acc.impressions > 0 ? acc.posWeighted / acc.impressions : 0,
});

/** Une las dos ventanas por URL y descarta lo que no pertenece al mercado. */
export function buildSeries(
  current: GscRow[],
  previous: GscRow[],
  market: Market,
): { series: PageSeries[]; excluded: ExcludedUrl[]; excludedTotal: number; mergedVariants: number; previousForMarket: GscRow[] } {
  const excluded: ExcludedUrl[] = [];
  const byUrlCurrent = new Map<string, Acc>();
  let mergedVariants = 0;

  for (const row of current) {
    if (!row.page) continue;
    const cls = classifyUrl(row.page, [market]);
    if (cls.reason !== 'MATCH') {
      excluded.push({ url: row.page, reason: cls.reason });
      continue;
    }
    // GSC devuelve como "páginas" distintas los anclajes de una misma URL
    // (`/x/#¿Como_obtener...`), además de variantes http/https y con query.
    // Son el mismo contenido: se SUMAN clics e impresiones y la posición se
    // pondera por impresiones. Elegir una sola variante borraba ~28% de las
    // impresiones del mercado (1,81 M → 1,32 M en México).
    const key = canonicalizeUrl(row.page);
    const acc = byUrlCurrent.get(key);
    if (acc) {
      mergedVariants += 1;
      addToAcc(acc, row);
    } else {
      byUrlCurrent.set(key, newAcc(row));
    }
  }

  const byUrlPrevious = new Map<string, Acc>();
  for (const row of previous) {
    if (!row.page) continue;
    const cls = classifyUrl(row.page, [market]);
    if (cls.reason !== 'MATCH') continue;
    const key = canonicalizeUrl(row.page);
    const acc = byUrlPrevious.get(key);
    if (acc) addToAcc(acc, row);
    else byUrlPrevious.set(key, newAcc(row));
  }

  const series: PageSeries[] = [];
  for (const [key, acc] of byUrlCurrent) {
    const prev = byUrlPrevious.get(key);
    series.push({
      url: acc.page, // URL de la variante más vista, para que el reporte muestre la real
      current: toMetrics(accToRow(acc)),
      previous: prev ? toMetrics(accToRow(prev)) : null,
    });
  }

  // Deduplicar motivos para que el reporte no repita la misma causa 40 veces.
  const seen = new Set<string>();
  const uniqueExcluded: ExcludedUrl[] = [];
  for (const ex of excluded) {
    const key = `${ex.reason}`;
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueExcluded.push(ex);
  }

  return {
    series,
    excluded: uniqueExcluded,
    excludedTotal: excluded.length,
    mergedVariants,
    previousForMarket: Array.from(byUrlPrevious.values()).map(accToRow),
  };
}

export function computeTotals(series: PageSeries[], previousRows: GscRow[]): MarketTotals {
  const clicks = series.reduce((a, s) => a + s.current.clicks, 0);
  const impressions = series.reduce((a, s) => a + s.current.impressions, 0);
  const prevClicks = previousRows.reduce((a, r) => a + r.clicks, 0);
  const prevImpressions = previousRows.reduce((a, r) => a + r.impressions, 0);

  return {
    clicks,
    impressions,
    ctr: ctrOf(clicks, impressions),
    clicksDelta: deltaPct(clicks, prevClicks),
    impressionsDelta: deltaPct(impressions, prevImpressions),
    pages: series.length,
    pagesPrevious: previousRows.length,
  };
}

export function computeSemaforo(alerts: Alert[], totals: MarketTotals): Severity {
  const hasRojo = alerts.some((a) => a.severity === 'ROJO');
  const clickDrop = totals.clicksDelta !== null && totals.clicksDelta <= -0.15;
  if (hasRojo || clickDrop) return 'ROJO';
  if (alerts.some((a) => a.severity === 'AMARILLO')) return 'AMARILLO';
  return 'VERDE';
}

export function runAlertas(input: {
  market: Market;
  current: GscRow[];
  previous: GscRow[];
  currentWindow: { start: string; end: string };
  previousWindow: { start: string; end: string };
  gaps?: DataGap[];
  /** Inventario de WordPress. Sin él no se puede detectar «sin tracción». */
  inventory?: ArticleInfo[];
}): AlertasResult {
  const { market, current, previous, currentWindow, previousWindow } = input;

  const { series, excluded, excludedTotal, mergedVariants, previousForMarket } = buildSeries(current, previous, market);
  // Los totales se comparan SIEMPRE contra el mismo mercado en el periodo
  // anterior. Comparar blog-actual contra todo-anterior inflaba la caída
  // (llegó a reportar −52,7% cuando la real era −9,8%).
  const totals = computeTotals(series, previousForMarket);

  const raw: Alert[] = [
    ...detectCtrCollapse(series, market),
    ...detectPositionDrop(series, market),
    ...detectImpressionLoss(series, market),
    ...detectQuickWin(series, market),
    ...(input.inventory && input.inventory.length > 0
      ? detectThinTraction(series, input.inventory, market)
      : []),
  ];

  const alerts: ScoredAlert[] = sortAlerts(raw).map((alert) => {
    const criteria = deriveCriteria(alert, market);
    const penalties = derivePenalties(alert, market);
    const score = scoreOpportunity(criteria, penalties);
    const action = resolveAction(alert.kind, score.band, score.coverage, {
      zeroImpressions: alert.current.impressions === 0,
    });
    return { ...alert, score, action };
  });

  const countsByKind: Record<string, number> = {};
  for (const a of alerts) countsByKind[a.kind] = (countsByKind[a.kind] ?? 0) + 1;

  // Se comparte la REFERENCIA al arreglo de huecos a propósito: los conectores
  // que se ejecutan después de detectar (DataForSEO, SERP) agregan huecos y
  // deben aparecer en el reporte. Copiarlo hacía que esos huecos se perdieran
  // y el reporte dijera «sin huecos» mientras gastaba 0 en un lote fallido.
  const gaps: DataGap[] = input.gaps ?? [];

  return {
    market,
    window: { current: currentWindow, previous: previousWindow },
    totals,
    semaforo: computeSemaforo(alerts, totals),
    alerts,
    excluded,
    excludedTotal,
    mergedVariants,
    countsByKind,
    gaps,
  };
}

/**
 * Repuntúa las alertas con volumen real de DataForSEO.
 * Se ejecuta después de detectar, porque sólo se consulta el volumen de las
 * URLs que ya entraron en la lista corta: cuesta dinero por llamada.
 */
export function enrichAlerts(
  alerts: ScoredAlert[],
  market: Market,
  demandByPage: Map<string, DemandInfo>,
  serpByPage: Map<string, SerpSignal> = new Map(),
  engagementByPage: Map<string, EngagementInfo> = new Map(),
): ScoredAlert[] {
  return alerts.map((alert) => {
    const demand = demandByPage.get(alert.url);
    const serp = serpByPage.get(alert.url);
    const engagement = engagementByPage.get(alert.url);
    if (!demand && !serp && !engagement) return alert;
    const criteria = deriveCriteria(alert, market, demand, serp, engagement);
    const penalties = derivePenalties(alert, market);
    const score = scoreOpportunity(criteria, penalties);
    return {
      ...alert,
      score,
      action: resolveAction(alert.kind, score.band, score.coverage, {
        zeroImpressions: alert.current.impressions === 0,
      }),
      ...(demand ? { demand } : {}),
      ...(serp ? { serp } : {}),
      ...(engagement ? { engagement } : {}),
    };
  });
}

export function topN(alerts: ScoredAlert[], n = 10): ScoredAlert[] {
  return [...alerts]
    .sort((a, b) => {
      const sev = (a.severity === 'ROJO' ? 0 : a.severity === 'AMARILLO' ? 1 : 2) -
        (b.severity === 'ROJO' ? 0 : b.severity === 'AMARILLO' ? 1 : 2);
      if (sev !== 0) return sev;
      if (b.score.score !== a.score.score) return b.score.score - a.score.score;
      return b.current.impressions - a.current.impressions;
    })
    .slice(0, n);
}

export function formatTotals(t: MarketTotals): string {
  const d = (v: number | null) => (v === null ? 's/d' : `${v > 0 ? '+' : ''}${round(v * 100, 1)}%`);
  return `${t.clicks.toLocaleString('es-MX')} clics (${d(t.clicksDelta)}), ${t.impressions.toLocaleString('es-MX')} impresiones (${d(t.impressionsDelta)}), CTR ${round(t.ctr * 100, 2)}%`;
}
