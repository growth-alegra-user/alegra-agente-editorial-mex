/**
 * Puntuación de una oportunidad sobre 100.
 *
 * Pesos fijados por el brief del proyecto (y confirmados en la automatización
 * en producción): demanda 20, impacto 20, urgencia 15, gap 15, lead magnet 10,
 * conexión Alegra 10, AEO 5, distribución 5.
 *
 * Umbrales: 75+ artículo con activo diferencial · 60–74 intervención ·
 * 40–59 backlog · <40 descartar.
 *
 * Regla de honestidad: si falta cobertura de datos, la puntuación NO se
 * presenta como completa. Por debajo de 60% de cobertura la decisión es
 * NEEDS_DATA, sin excepción.
 */

import type { Alert, Decision, Market, ScoreBand, ScoreResult, SerpSignal } from './types.ts';
import { expectedCtr, logScale, round } from './metrics.ts';

export const WEIGHTS = {
  demanda: 20,
  impacto: 20,
  urgencia: 15,
  gap: 15,
  leadMagnet: 10,
  alegra: 10,
  aeo: 5,
  distribucion: 5,
} as const;

export type Criterion = keyof typeof WEIGHTS;

export const MIN_COVERAGE = 0.6;

export type CriterionInput = Partial<Record<Criterion, number>>;

/**
 * Convierte una alerta en valores 0..1 por criterio.
 * Los criterios que exigen fuentes que hoy no están conectadas
 * (DataForSEO para volumen, GA4 para leads, WordPress para edad del artículo)
 * se omiten a propósito: quedan como `missingCriteria`, no como cero.
 */
export type DemandInfo = {
  /** Volumen mensual de Google Ads. null si no hay dato. */
  volume: number | null;
  primaryQuery: string | null;
  source: 'DATAFORSEO' | 'GSC_PROXY';
};

/** North Star Metric satélite: sesiones y sesiones con interacción. */
export type EngagementInfo = {
  sessions: number;
  engagedSessions: number;
  engagementRate: number;
  source: 'GA4';
};

/** Techo de normalización del volumen. No es una regla de negocio por país. */
export const DEMAND_CEILING = 500_000;

/**
 * Convierte una alerta en valores 0..1 por criterio.
 *
 * La demanda usa volumen de DataForSEO cuando existe. Si no existe, cae a
 * impresiones de GSC y lo declara: un proxy nunca se presenta como volumen.
 */
export function deriveCriteria(
  alert: Alert,
  market: Market,
  demand?: DemandInfo,
  serp?: SerpSignal,
  engagement?: EngagementInfo,
): CriterionInput {
  const imp = alert.current.impressions;
  const out: CriterionInput = {};

  if (demand?.source === 'DATAFORSEO' && demand.volume !== null && demand.volume > 0) {
    out.demanda = logScale(demand.volume, DEMAND_CEILING);
  } else {
    out.demanda = logScale(imp, 200_000);
  }

  // AEO: potencial de que una respuesta generada cite a Alegra.
  // Sin presencia en el top 10 hay más espacio que ganar (aunque también menos
  // señal de que la intención se pueda capturar: por eso no llega a 1 salvo
  // que además haya preguntas PAA que estructuren la respuesta).
  if (serp) {
    const base = serp.alegraRank === null ? 0.7 : serp.alegraRank <= 3 ? 0.2 : 0.55;
    const paaBoost = serp.paaCount > 0 ? 0.3 : 0;
    out.aeo = Math.min(1, base + paaBoost);
  }

  // Impacto: se mide en la moneda de la NSM satélite cuando GA4 está conectado
  // (sesiones con interacción), y en clics cuando no. Nunca se suman las dos:
  // son unidades distintas y sumarlas inventaría una cifra que no existe.
  const lost = alert.signals.lostClicksEstimate ?? alert.signals.upsideClicksToTop3 ?? 0;
  if (engagement && engagement.engagedSessions > 0) {
    out.impacto = logScale(engagement.engagedSessions, 2_000);
  } else {
    out.impacto = logScale(lost, 5_000);
  }

  // Urgencia: severidad de la alerta + cercanía al top 10.
  const sev = alert.severity === 'ROJO' ? 1 : alert.severity === 'AMARILLO' ? 0.6 : 0.2;
  const posFactor = alert.current.position <= 10 ? 1 : 0.5;
  out.urgencia = Math.min(1, sev * posFactor);

  // Gap real: distancia entre el CTR actual y el esperado para su posición.
  const expected = expectedCtr(alert.current.position, market.ctrBenchmarks);
  if (expected !== null && expected > 0) {
    out.gap = Math.max(0, Math.min(1, (expected - alert.current.ctr) / expected));
  }

  return out;
}

export function scoreOpportunity(
  input: CriterionInput,
  penalties: Array<{ code: string; points: number; reason: string }> = [],
): ScoreResult {
  const criteria: ScoreResult['criteria'] = {};
  const missingCriteria: string[] = [];

  let scoreRaw = 0;
  let missingWeight = 0;

  for (const [key, weight] of Object.entries(WEIGHTS) as Array<[Criterion, number]>) {
    const value = input[key];
    if (value === undefined) {
      missingCriteria.push(key);
      missingWeight += weight;
      continue;
    }
    const clamped = Math.max(0, Math.min(1, value));
    const points = clamped * weight;
    scoreRaw += points;
    criteria[key] = { value: round(clamped, 3), weight, points: round(points, 2) };
  }

  const totalWeight = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  const availableWeight = totalWeight - missingWeight;
  const maxPossible = availableWeight;
  const coverage = totalWeight === 0 ? 0 : availableWeight / totalWeight;

  const penaltyPoints = penalties.reduce((acc, p) => acc + Math.max(0, p.points), 0);
  const afterPenalties = Math.max(0, scoreRaw - penaltyPoints);

  // Normalizado sobre el peso disponible, para poder comparar con 75/60/40.
  const score = availableWeight > 0 ? (afterPenalties / availableWeight) * totalWeight : 0;
  const scoreRounded = round(score, 1);

  let band: ScoreBand;
  if (coverage < MIN_COVERAGE) {
    band = 'BAJA';
  } else if (scoreRounded >= 75) {
    band = 'ALTA';
  } else if (scoreRounded >= 60) {
    band = 'MEDIA';
  } else if (scoreRounded >= 40) {
    band = 'BAJA';
  } else {
    band = 'DESCARTAR';
  }

  // Confianza: cobertura × (1 − castigo por penalizaciones).
  const penaltyFactor = scoreRaw > 0 ? afterPenalties / scoreRaw : 0;
  const confidence = round(Math.max(0, Math.min(1, coverage * penaltyFactor)), 2);

  return {
    band,
    score: scoreRounded,
    scoreRaw: round(scoreRaw, 2),
    maxPossible,
    coverage: round(coverage, 2),
    criteria,
    missingCriteria,
    penalties,
    confidence,
  };
}

/**
 * La acción NO se deduce de la puntuación.
 *
 * Una puntuación alta sobre una URL que ya existe significa «esta URL merece
 * trabajo», no «crea un artículo nuevo». Confundir ambas cosas produce el error
 * más caro posible: duplicar contenido que ya rankea.
 */
export function resolveAction(
  kind: Alert['kind'],
  band: ScoreBand,
  coverage: number,
  opts: { zeroImpressions?: boolean } = {},
): Decision {
  if (coverage < MIN_COVERAGE) return 'NEEDS_DATA';
  if (band === 'DESCARTAR') return 'DESCARTAR';

  // Un artículo publicado, con edad suficiente y CERO impresiones no es un
  // problema editorial: es un problema técnico (indexación, enlaces internos,
  // canonical). Mandarlo al backlog sería archivarlo sin mirarlo.
  if (kind === 'THIN_TRACTION' && opts.zeroImpressions) return 'TECHNICAL_REPAIR';

  switch (kind) {
    case 'CTR_COLLAPSE':
    case 'POSITION_DROP':
    case 'IMPRESSION_LOSS':
    case 'QUICK_WIN':
    case 'THIN_TRACTION':
      // Todas son URLs existentes: siempre intervención, nunca creación.
      return band === 'BAJA' ? 'BACKLOG' : 'INTERVENIR';
    default:
      return band === 'BAJA' ? 'BACKLOG' : 'INTERVENIR';
  }
}

export const DECISION_LABEL: Record<Decision, string> = {
  CREAR_CON_ACTIVO: 'Crear artículo + activo diferencial',
  INTERVENIR: 'Intervenir la URL existente',
  MAINTAIN: 'Mantener sin cambios',
  DISTRIBUTE: 'Distribuir, no reescribir',
  BACKLOG: 'Al backlog o distribución',
  DESCARTAR: 'Descartar',
  TECHNICAL_REPAIR: 'Revisión técnica antes de escribir',
  NEEDS_DATA: 'Faltan datos para decidir',
};

/**
 * Penalizaciones aplicables con las fuentes de este primer bloque.
 * Las que dependen de datos ausentes (canibalización, intención, vigencia)
 * se aplicarán cuando existan sus conectores.
 */
export function derivePenalties(alert: Alert, market: Market): Array<{
  code: string;
  points: number;
  reason: string;
}> {
  const out: Array<{ code: string; points: number; reason: string }> = [];

  // Contenido commodity: mucha impresión, casi ningún clic sostenido.
  if (alert.kind === 'CTR_COLLAPSE' && alert.signals.ctrRatio !== undefined && alert.signals.ctrRatio < 0.2) {
    out.push({
      code: 'CTR_MUY_BAJO',
      points: 5,
      reason: 'CTR por debajo del 20% de lo esperado: señal de empaquetado SERP roto, no de falta de demanda',
    });
  }

  // Fuera del top 10 y cayendo: la intervención puede no ser suficiente.
  if (alert.kind === 'POSITION_DROP' && alert.current.position > 15) {
    out.push({
      code: 'FUERA_TOP15',
      points: 8,
      reason: 'La URL ya está fuera del top 15: intervenir puede no bastar sin refuerzo de autoridad',
    });
  }

  // Mercado sin propiedad GA4 declarada: no se puede atribuir lead.
  if (market.ga4PropertyId === null) {
    out.push({
      code: 'SIN_GA4',
      points: 3,
      reason: 'Mercado sin propiedad GA4 declarada: el impacto en leads no es verificable',
    });
  }

  return out;
}
