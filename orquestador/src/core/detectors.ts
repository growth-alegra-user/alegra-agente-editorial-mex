/**
 * Detectores deterministas de señales SEO.
 *
 * Cada detector recibe métricas ya calculadas y devuelve alertas con las
 * señales numéricas que las sostienen. No hay interpretación aquí: eso es
 * trabajo del agente con el modelo, y sólo después.
 */

import type { Alert, Metrics, Market } from './types.ts';
import { deltaPct, expectedCtr, positionDelta, pct, round } from './metrics.ts';
import { canonicalizeUrl } from './url-market.ts';

export type PageSeries = {
  url: string;
  current: Metrics;
  previous: Metrics | null;
};

/**
 * Impresiones altas + CTR muy por debajo de lo esperado para su posición.
 * Señal típica de título/snippet que no genera clic: se ve y no se pulsa.
 */
export function detectCtrCollapse(series: PageSeries[], market: Market): Alert[] {
  const { minImpressions, ctrCollapseFactor, minLostClicks } = market.alerts;
  const out: Alert[] = [];

  for (const s of series) {
    if (s.current.impressions < minImpressions) continue;
    const expected = expectedCtr(s.current.position, market.ctrBenchmarks);
    if (expected === null) continue;

    const threshold = expected * ctrCollapseFactor;
    if (s.current.ctr >= threshold) continue;

    const lostClicks = Math.max(0, Math.round(s.current.impressions * (expected - s.current.ctr)));
    // Filtro de ruido: sin esto, cualquier página con miles de impresiones y
    // CTR bajo entra como alerta y el reporte se vuelve inútil (151 casos).
    if (lostClicks < minLostClicks) continue;
    out.push({
      kind: 'CTR_COLLAPSE',
      marketId: market.id,
      url: s.url,
      current: s.current,
      previous: s.previous,
      severity: s.current.position <= 10 ? 'ROJO' : 'AMARILLO',
      detector: 'detectCtrCollapse',
      signals: {
        impressions: s.current.impressions,
        ctr: round(s.current.ctr, 4),
        expectedCtr: expected,
        ctrRatio: round(s.current.ctr / expected, 3),
        position: round(s.current.position, 1),
        lostClicksEstimate: lostClicks,
      },
      evidence: [
        `${s.current.impressions.toLocaleString('es-MX')} impresiones en la ventana`,
        `CTR ${pct(s.current.ctr)} frente a ${pct(expected)} esperado para posición ${round(s.current.position, 1)}`,
        `equivale a ${lostClicks.toLocaleString('es-MX')} clics potenciales no capturados`,
      ],
    });
  }
  return out;
}

/** Pérdida de posiciones frente al periodo anterior. */
export function detectPositionDrop(series: PageSeries[], market: Market): Alert[] {
  const { positionDropMin, minImpressions } = market.alerts;
  const out: Alert[] = [];

  for (const s of series) {
    if (!s.previous) continue;
    if (s.current.impressions < minImpressions) continue;
    const drop = positionDelta(s.current.position, s.previous.position);
    if (drop < positionDropMin) continue;

    out.push({
      kind: 'POSITION_DROP',
      marketId: market.id,
      url: s.url,
      current: s.current,
      previous: s.previous,
      severity: drop >= positionDropMin * 2 ? 'ROJO' : 'AMARILLO',
      detector: 'detectPositionDrop',
      signals: {
        positionBefore: round(s.previous.position, 1),
        positionNow: round(s.current.position, 1),
        drop: round(drop, 1),
        clicksBefore: s.previous.clicks,
        clicksNow: s.current.clicks,
        impressionsBefore: s.previous.impressions,
        impressionsNow: s.current.impressions,
      },
      evidence: [
        `posición ${round(s.previous.position, 1)} → ${round(s.current.position, 1)} (${round(drop, 1)} puestos)`,
        `clics ${s.previous.clicks} → ${s.current.clicks}`,
        `impresiones ${s.previous.impressions} → ${s.current.impressions}`,
      ],
    });
  }
  return out;
}

/** Pérdida material de clics con impresiones estables: el problema es el snippet. */
export function detectImpressionLoss(series: PageSeries[], market: Market): Alert[] {
  const { minImpressions } = market.alerts;
  const out: Alert[] = [];

  for (const s of series) {
    if (!s.previous) continue;
    if (s.previous.impressions < minImpressions) continue;
    const clickDelta = deltaPct(s.current.clicks, s.previous.clicks);
    const impDelta = deltaPct(s.current.impressions, s.previous.impressions);
    if (clickDelta === null || impDelta === null) continue;
    if (clickDelta > -0.25) continue;
    if (impDelta < -0.15) continue; // si caen impresiones, ya lo cubre otra alerta

    out.push({
      kind: 'IMPRESSION_LOSS',
      marketId: market.id,
      url: s.url,
      current: s.current,
      previous: s.previous,
      severity: 'AMARILLO',
      detector: 'detectImpressionLoss',
      signals: {
        clicksBefore: s.previous.clicks,
        clicksNow: s.current.clicks,
        clickDelta: round(clickDelta, 3),
        impressionsBefore: s.previous.impressions,
        impressionsNow: s.current.impressions,
        impressionDelta: round(impDelta, 3),
      },
      evidence: [
        `clics ${pct(clickDelta)} con impresiones ${pct(impDelta)}`,
        `las impresiones se sostienen: la pérdida es de CTR, no de visibilidad`,
      ],
    });
  }
  return out;
}

/** Posición 4–15 con volumen relevante: alcanzable el top 3. */
export function detectQuickWin(series: PageSeries[], market: Market): Alert[] {
  const { quickWinMinPosition, quickWinMaxPosition, minQuickWinImpressions } = market.alerts;
  const out: Alert[] = [];

  for (const s of series) {
    const p = s.current.position;
    if (p < quickWinMinPosition || p > quickWinMaxPosition) continue;
    if (s.current.impressions < minQuickWinImpressions) continue;

    const top3Ctr = expectedCtr(3, market.ctrBenchmarks) ?? 0;
    const upside = Math.max(0, Math.round(s.current.impressions * (top3Ctr - s.current.ctr)));

    out.push({
      kind: 'QUICK_WIN',
      marketId: market.id,
      url: s.url,
      current: s.current,
      previous: s.previous,
      severity: 'AMARILLO',
      detector: 'detectQuickWin',
      signals: {
        position: round(p, 1),
        impressions: s.current.impressions,
        ctr: round(s.current.ctr, 4),
        upsideClicksToTop3: upside,
      },
      evidence: [
        `posición ${round(p, 1)} con ${s.current.impressions.toLocaleString('es-MX')} impresiones`,
        `subir al top 3 valdría hasta ${upside.toLocaleString('es-MX')} clics más`,
      ],
    });
  }
  return out;
}

/** Artículo publicado, con su edad calculada. Viene del inventario de WordPress. */
export type ArticleInfo = {
  url: string;
  date: string;
  modified: string;
  ageDays: number;
  /** posts, glosario, descargables… */
  type?: string;
};

/**
 * Artículos nuevos sin tracción: publicados hace más de N días y todavía no
 * aparecen en búsqueda (o aparecen de forma insignificante).
 *
 * Es la única señal que necesita el inventario de WordPress: sin la fecha de
 * publicación no se puede distinguir «aún no despega» de «murió».
 */
export function detectThinTraction(
  series: PageSeries[],
  inventory: ArticleInfo[],
  market: Market,
): Alert[] {
  const { thinTractionAgeDays, thinTractionMaxImpressions, thinTractionMaxAgeDays } = market.alerts;
  const byKey = new Map<string, PageSeries>();
  for (const s of series) byKey.set(canonicalizeUrl(s.url), s);

  const out: Alert[] = [];

  for (const article of inventory) {
    if (article.ageDays < thinTractionAgeDays) continue;
    if (article.ageDays > thinTractionMaxAgeDays) continue;

    const key = canonicalizeUrl(article.url);
    const s = byKey.get(key);
    const impressions = s?.current.impressions ?? 0;
    if (impressions >= thinTractionMaxImpressions) continue;

    const clicks = s?.current.clicks ?? 0;
    const position = s?.current.position ?? 0;
    const zero = impressions === 0;

    out.push({
      kind: 'THIN_TRACTION',
      marketId: market.id,
      url: article.url,
      current: { clicks, impressions, ctr: impressions > 0 ? clicks / impressions : 0, position },
      previous: s?.previous ?? null,
      severity: zero && article.ageDays >= 30 ? 'ROJO' : 'AMARILLO',
      detector: 'detectThinTraction',
      signals: {
        ageDays: article.ageDays,
        impressions,
        clicks,
        position: round(position, 1),
      },
      evidence: [
        `publicado hace ${article.ageDays} días${article.type ? ` (tipo: ${article.type})` : ''}`,
        zero
          ? 'no tiene ninguna impresión en la ventana: Google no lo está mostrando'
          : `sólo ${impressions.toLocaleString('es-MX')} impresiones en la ventana`,
        clicks === 0 ? 'cero clics' : `${clicks} clics`,
      ],
    });
  }

  return out;
}

const SEVERITY_ORDER: Record<string, number> = { ROJO: 0, AMARILLO: 1, VERDE: 2 };
const KIND_ORDER: Record<string, number> = {
  CTR_COLLAPSE: 0,
  POSITION_DROP: 1,
  IMPRESSION_LOSS: 2,
  QUICK_WIN: 3,
  THIN_TRACTION: 4,
};

export function sortAlerts(alerts: Alert[]): Alert[] {
  return [...alerts].sort((a, b) => {
    const s = (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9);
    if (s !== 0) return s;
    const k = (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9);
    if (k !== 0) return k;
    return b.current.impressions - a.current.impressions;
  });
}
