/**
 * Aritmética de métricas. Determinista y sin dependencias.
 * Regla del proyecto: ningún número de este módulo viene del modelo.
 */

import type { Metrics } from './types.ts';

export function ctrOf(clicks: number, impressions: number): number {
  if (impressions <= 0) return 0;
  return clicks / impressions;
}

export function safeDiv(num: number, den: number): number {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
  return num / den;
}

/** Variación relativa entre dos valores. null si no hay base comparable. */
export function deltaPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / previous;
}

/** Cambio de posición. Positivo = empeoró (número de puesto más alto). */
export function positionDelta(current: number, previous: number): number {
  return current - previous;
}

export function round(value: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

export function pct(value: number, decimals = 2): string {
  return `${round(value * 100, decimals)}%`;
}

export function toMetrics(row: { clicks: number; impressions: number; position: number }): Metrics {
  return {
    clicks: row.clicks,
    impressions: row.impressions,
    ctr: ctrOf(row.clicks, row.impressions),
    position: row.position,
  };
}

/** CTR esperado según la banda de posición. Heurística configurable, no dato de Google. */
export function expectedCtr(
  position: number,
  bands: Array<{ maxPosition: number; expectedCtr: number }>,
): number | null {
  const sorted = [...bands].sort((a, b) => a.maxPosition - b.maxPosition);
  for (const band of sorted) {
    if (position <= band.maxPosition) return band.expectedCtr;
  }
  return null;
}

/**
 * Escala logarítmica 0..1 sobre un techo declarado.
 * Se usa para convertir impresiones/clics en un valor comparable de puntuación.
 */
export function logScale(value: number, ceiling: number): number {
  if (value <= 0) return 0;
  const safeCeiling = Math.max(ceiling, 1);
  const v = Math.log10(1 + value) / Math.log10(1 + safeCeiling);
  return Math.max(0, Math.min(1, v));
}
