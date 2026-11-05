/**
 * Generación de briefs con contrato de evidencia.
 *
 * El modelo NO calcula nada: recibe un paquete cerrado de evidencia con IDs y
 * solo puede afirmar cosas que citen esos IDs. Toda afirmación sin evidencia se
 * descarta antes de llegar a la persona que aprueba.
 */

import type { ScoredAlert } from '../pipeline/alertas.ts';
import type { Market } from '../core/types.ts';
import { pct, round } from '../core/metrics.ts';
import { complete, type LlmConfig, type LlmResponse } from './client.ts';

export type EvidenceItem = {
  id: string;
  label: string;
  value: string;
};

/** Evidencia disponible para una alerta. Son los únicos IDs citables. */
export function buildEvidence(alert: ScoredAlert): EvidenceItem[] {
  const items: EvidenceItem[] = [
    { id: 'gsc.impressions', label: 'Impresiones en la ventana', value: alert.current.impressions.toLocaleString('es-MX') },
    { id: 'gsc.clicks', label: 'Clics en la ventana', value: alert.current.clicks.toLocaleString('es-MX') },
    { id: 'gsc.ctr', label: 'CTR actual', value: pct(alert.current.ctr) },
    { id: 'gsc.position', label: 'Posición media', value: String(round(alert.current.position, 1)) },
  ];

  if (alert.demand?.volume !== null && alert.demand?.volume !== undefined) {
    items.push({
      id: 'dfs.volume',
      label: 'Volumen mensual (Google Ads)',
      value: `${alert.demand.volume.toLocaleString('es-MX')} búsquedas/mes para «${alert.demand.primaryQuery ?? '—'}»`,
    });
  }
  if (alert.serp) {
    items.push({
      id: 'serp.alegra_rank',
      label: 'Posición de Alegra en el top 10 del SERP',
      value: alert.serp.alegraRank === null ? 'no aparece' : `posición ${alert.serp.alegraRank}`,
    });
    if (alert.serp.paaCount > 0) {
      items.push({
        id: 'serp.paa',
        label: 'Preguntas en People Also Ask',
        value: alert.serp.paaQuestions.slice(0, 4).map((q) => `«${q}»`).join(' · '),
      });
    }
    if (alert.serp.topDomains.length > 0) {
      items.push({ id: 'serp.top_domains', label: 'Dominios en el top', value: alert.serp.topDomains.join(', ') });
    }
  }
  if (alert.engagement) {
    items.push({
      id: 'ga4.sessions',
      label: 'Sesiones (GA4)',
      value: alert.engagement.sessions.toLocaleString('es-MX'),
    });
    items.push({
      id: 'ga4.engaged_sessions',
      label: 'Sesiones con interacción (GA4)',
      value: alert.engagement.engagedSessions.toLocaleString('es-MX'),
    });
  }
  if (alert.kind === 'THIN_TRACTION' && alert.signals.ageDays !== undefined) {
    items.push({
      id: 'wp.age_days',
      label: 'Días desde la publicación',
      value: String(alert.signals.ageDays),
    });
  }
  return items;
}

const SYSTEM = `Eres analista editorial SEO/AEO de Inteligencia Empresarial (Alegra).
Trabajas para dueños de pyme, nunca para contadores.

REGLAS INNEGOCIABLES
1. Solo puedes afirmar lo que esté respaldado por la evidencia entregada. Cada afirmación cita IDs de esa lista.
2. No inventes métricas, volúmenes, posiciones ni fechas. Si falta un dato, decláralo en "missingData".
3. No propongas publicar, editar ni tocar WordPress, Rank Math, canonical, robots ni slugs. Esto es solo diagnóstico y brief.
4. La extensión debe responder al SERP y a la intención; no impongas longitudes fijas.
5. Responde en español neutro, profesional y concreto. Nada de relleno.
6. Devuelve EXCLUSIVAMENTE un objeto JSON con la forma pedida.
7. No compares métricas de fuentes distintas como si fueran un embudo: las impresiones de GSC no son sesiones de GA4 y la brecha entre ambas no mide «fuga en el clic». Si necesitas hablar de conversión de impresión a clic, usa solo CTR de GSC. Si las sesiones superan los clics, eso se explica por tráfico no orgánico, no por fuga.
8. Cuando la evidencia no alcance para una conclusión, dilo en "missingData" en lugar de rellenar con una hipótesis.`;

export type BriefCause = { claim: string; evidenceIds: string[] };

export type Brief = {
  intent: string;
  causes: BriefCause[];
  temporality: string;
  commodityAssessment: string;
  recommendedType: 'INTERVENIR' | 'CREAR_CON_ACTIVO' | 'TECHNICAL_REPAIR' | 'DESCARTAR';
  confidence: number;
  risks: string[];
  kpis: string[];
  outline: Array<{ h2: string; purpose: string }>;
  faqs: string[];
  leadMagnet: string | null;
  missingData: string[];
};

export type BriefResult = {
  ok: boolean;
  brief?: Brief;
  /** Causas descartadas por citar evidencia inexistente o ninguna. */
  rejectedClaims: BriefCause[];
  evidence: EvidenceItem[];
  llm: LlmResponse;
  error?: string;
};

function buildUserPrompt(alert: ScoredAlert, market: Market, evidence: EvidenceItem[]): string {
  const lines: string[] = [];
  lines.push(`MERCADO: ${market.countryCode} (${market.locale}) · tono: ${market.tone.person}, ${market.tone.register}`);
  lines.push(`URL: ${alert.url}`);
  lines.push(`SEÑAL DETECTADA: ${alert.kind} (${alert.severity})`);
  lines.push(`ACCIÓN PROPUESTA POR EL MOTOR: ${alert.action}`);
  lines.push('');
  lines.push('EVIDENCIA DISPONIBLE (estos son los ÚNICOS IDs citables):');
  for (const e of evidence) lines.push(`- ${e.id} → ${e.label}: ${e.value}`);
  lines.push('');
  lines.push('TAREA: explica la causa probable y arma el brief de intervención.');
  lines.push('');
  lines.push('Devuelve JSON con exactamente esta forma:');
  lines.push(`{
  "intent": "intención de búsqueda dominante",
  "causes": [{ "claim": "afirmación", "evidenceIds": ["gsc.ctr"] }],
  "temporality": "¿es estacional o estructural? y por qué",
  "commodityAssessment": "¿el contenido es genérico o aporta algo difícil de replicar?",
  "recommendedType": "INTERVENIR | CREAR_CON_ACTIVO | TECHNICAL_REPAIR | DESCARTAR",
  "confidence": 0.0,
  "risks": ["riesgo"],
  "kpis": ["KPI medible con su horizonte"],
  "outline": [{ "h2": "encabezado propuesto", "purpose": "qué resuelve" }],
  "faqs": ["pregunta frecuente a responder"],
  "leadMagnet": "activo diferencial propuesto o null",
  "missingData": ["dato que falta para decidir mejor"]
}`);
  return lines.join('\n');
}

/**
 * El modelo a veces traduce la etiqueta o la escribe a su manera («INTERVENE»,
 * «optimizar», «create»). Es un rótulo, no un brief malo: se normaliza al
 * vocabulario propio y solo se rechaza lo que no se reconoce. Rechazar el
 * brief entero por una palabra tira la corrida después de haber pagado Ahrefs
 * y Search Console.
 */
const SINONIMOS_TIPO: Record<string, Brief['recommendedType']> = {
  INTERVENIR: 'INTERVENIR',
  INTERVENE: 'INTERVENIR',
  INTERVENIR_URL: 'INTERVENIR',
  OPTIMIZAR: 'INTERVENIR',
  OPTIMIZE: 'INTERVENIR',
  OPTIMIZACION: 'INTERVENIR',
  UPDATE: 'INTERVENIR',
  ACTUALIZAR: 'INTERVENIR',
  MEJORAR: 'INTERVENIR',
  CREAR_CON_ACTIVO: 'CREAR_CON_ACTIVO',
  CREAR: 'CREAR_CON_ACTIVO',
  CREATE: 'CREAR_CON_ACTIVO',
  CREATE_WITH_ASSET: 'CREAR_CON_ACTIVO',
  CREAR_CON_LEAD_MAGNET: 'CREAR_CON_ACTIVO',
  TECHNICAL_REPAIR: 'TECHNICAL_REPAIR',
  REPARACION_TECNICA: 'TECHNICAL_REPAIR',
  REPARAR_TECNICO: 'TECHNICAL_REPAIR',
  DESCARTAR: 'DESCARTAR',
  DISCARD: 'DESCARTAR',
  NO_ACTION: 'DESCARTAR',
};

/** Devuelve la etiqueta canónica, o null si no se reconoce ninguna. */
export function normalizarTipoRecomendado(value: unknown): Brief['recommendedType'] | null {
  if (typeof value !== 'string') return null;
  const clave = value
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return SINONIMOS_TIPO[clave] ?? null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

/** Valida la forma y, sobre todo, que las afirmaciones citen evidencia real. */
export function validateBrief(
  raw: unknown,
  validIds: Set<string>,
): { brief?: Brief; rejectedClaims: BriefCause[]; errors: string[] } {
  const errors: string[] = [];
  const rejectedClaims: BriefCause[] = [];

  if (typeof raw !== 'object' || raw === null) {
    return { rejectedClaims, errors: ['la salida no es un objeto JSON'] };
  }
  const o = raw as Record<string, unknown>;

  const causesRaw = Array.isArray(o.causes) ? o.causes : [];
  const causes: BriefCause[] = [];
  for (const c of causesRaw) {
    if (typeof c !== 'object' || c === null) continue;
    const claim = (c as Record<string, unknown>).claim;
    const ids = asStringArray((c as Record<string, unknown>).evidenceIds);
    if (typeof claim !== 'string' || claim.trim() === '') continue;
    const valid = ids.filter((id) => validIds.has(id));
    if (valid.length === 0) {
      rejectedClaims.push({ claim, evidenceIds: ids });
      continue;
    }
    causes.push({ claim, evidenceIds: valid });
  }

  if (causes.length === 0) errors.push('ninguna afirmación quedó respaldada por evidencia verificable');

  const recommendedType = normalizarTipoRecomendado(o.recommendedType);
  if (recommendedType === null) {
    errors.push(`recommendedType inválido: ${String(o.recommendedType)}`);
  }

  const confidenceRaw = Number(o.confidence);
  const confidence = Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(1, confidenceRaw)) : 0;

  const outline = (Array.isArray(o.outline) ? o.outline : [])
    .map((h) => {
      if (typeof h !== 'object' || h === null) return null;
      const h2 = (h as Record<string, unknown>).h2;
      const purpose = (h as Record<string, unknown>).purpose;
      if (typeof h2 !== 'string' || h2.trim() === '') return null;
      return { h2, purpose: typeof purpose === 'string' ? purpose : '' };
    })
    .filter((x): x is { h2: string; purpose: string } => x !== null);

  if (errors.length > 0) return { rejectedClaims, errors };

  return {
    rejectedClaims,
    errors: [],
    brief: {
      intent: typeof o.intent === 'string' ? o.intent : '',
      causes,
      temporality: typeof o.temporality === 'string' ? o.temporality : '',
      commodityAssessment: typeof o.commodityAssessment === 'string' ? o.commodityAssessment : '',
      recommendedType: recommendedType as Brief['recommendedType'],
      confidence,
      risks: asStringArray(o.risks),
      kpis: asStringArray(o.kpis),
      outline,
      faqs: asStringArray(o.faqs),
      leadMagnet: typeof o.leadMagnet === 'string' && o.leadMagnet.trim() !== '' ? o.leadMagnet : null,
      missingData: asStringArray(o.missingData),
    },
  };
}

/**
 * Extrae JSON de una respuesta que puede venir con vallas de Markdown o con
 * texto alrededor. Muchos modelos ignoran `response_format` y devuelven
 * ```json … ``` igual: eso no es un fallo del brief, es un formato.
 */
export function extractJson(text: string): unknown | null {
  const attempts: string[] = [text.trim()];

  // Quitar vallas ```json ... ``` o ``` ... ```
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced && fenced[1]) attempts.push(fenced[1].trim());

  // Recortar desde la primera { hasta la última }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) attempts.push(text.slice(start, end + 1));

  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate);
    } catch {
      /* siguiente intento */
    }
  }
  return null;
}

export type Completer = (cfg: LlmConfig, req: Parameters<typeof complete>[1]) => Promise<LlmResponse>;

export async function generateBrief(
  cfg: LlmConfig,
  alert: ScoredAlert,
  market: Market,
  completer: Completer = complete,
): Promise<BriefResult> {
  const evidence = buildEvidence(alert);
  const validIds = new Set(evidence.map((e) => e.id));

  const llm = await completer(cfg, {
    system: SYSTEM,
    user: buildUserPrompt(alert, market, evidence),
    // El brief es una decisión estructurada sobre datos que ya vienen dados: no
    // necesita razonamiento extendido. Medido: con razonamiento alto costaba
    // ~5.500 tokens; apagado, ~1.500. Es el 30 % del coste de cada artículo.
    level: 'low',
    json: true,
    temperature: 0.2,
    maxTokens: 9000,
  });

  if (!llm.ok) return { ok: false, rejectedClaims: [], evidence, llm, error: llm.error };

  const parsed = extractJson(llm.text);
  if (parsed === null) {
    return {
      ok: false,
      rejectedClaims: [],
      evidence,
      llm,
      error: `el modelo no devolvió JSON válido. Inicio de la respuesta: ${llm.text.slice(0, 200).replace(/\s+/g, ' ')}`,
    };
  }

  const { brief, rejectedClaims, errors } = validateBrief(parsed, validIds);
  if (brief) return { ok: true, brief, rejectedClaims, evidence, llm };

  // Un error de etiqueta no justifica perder la corrida: se pide corregir solo
  // ese campo, una vez. Cualquier otro fallo (afirmaciones sin evidencia) no se
  // reintenta: volver a preguntar produce otra invención más cara.
  const soloEtiqueta = errors.length === 1 && /^recommendedType inválido/.test(errors[0] ?? '');
  if (soloEtiqueta) {
    const correccion = await completer(cfg, {
      system: SYSTEM,
      user:
        `${buildUserPrompt(alert, market, evidence)}\n\n` +
        'CORRECCIÓN OBLIGATORIA: el campo "recommendedType" debe ser exactamente uno de ' +
        'INTERVENIR, CREAR_CON_ACTIVO, TECHNICAL_REPAIR o DESCARTAR. ' +
        'Devuelve el mismo JSON con ese campo corregido y nada más cambiado.',
      level: 'low',
      json: true,
      temperature: 0,
      maxTokens: 9000,
    });
    if (correccion.ok) {
      const segundo = extractJson(correccion.text);
      if (segundo !== null) {
        const r2 = validateBrief(segundo, validIds);
        if (r2.brief) return { ok: true, brief: r2.brief, rejectedClaims: r2.rejectedClaims, evidence, llm: correccion };
        return { ok: false, rejectedClaims: r2.rejectedClaims, evidence, llm: correccion, error: r2.errors.join(' | ') };
      }
    }
  }

  return { ok: false, rejectedClaims, evidence, llm, error: errors.join(' | ') };
}
