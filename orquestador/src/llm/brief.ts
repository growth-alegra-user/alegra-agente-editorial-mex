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
import { bloqueTerminologia } from '../drafts/terminologia.ts';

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

/**
 * Un H2 del artículo con sus H3: el esqueleto que el redactor debe seguir.
 *
 * `keywords` es la asignación que evita la sobreoptimización: cada secundaria se
 * resuelve en UNA sección concreta, no repartida por el artículo ni metida en un
 * apartado artificial.
 */
export type BriefOutline = { h2: string; purpose: string; h3: string[]; keywords: string[] };

/** Enlace interno con su texto ancla: el brief decide dónde y con qué frase. */
export type BriefInterlink = { anchor: string; url: string; motivo: string };

export type Brief = {
  intent: string;
  causes: BriefCause[];
  temporality: string;
  commodityAssessment: string;
  recommendedType: 'INTERVENIR' | 'CREAR_CON_ACTIVO' | 'TECHNICAL_REPAIR' | 'DESCARTAR';
  confidence: number;
  risks: string[];
  kpis: string[];
  outline: BriefOutline[];
  /** En comparativas: los productos que se comparan, por su nombre comercial. */
  productosComparados: string[];
  interlinks: BriefInterlink[];
  faqs: string[];
  leadMagnet: string | null;
  missingData: string[];
};

export type BriefResult = {
  ok: boolean;
  brief?: Brief;
  /** Causas descartadas por citar evidencia inexistente o ninguna. */
  rejectedClaims: BriefCause[];
  /** Cumple lo mínimo pero conviene saberlo (un H2 demasiado largo, pocas FAQ). */
  avisos: string[];
  evidence: EvidenceItem[];
  llm: LlmResponse;
  error?: string;
};

function buildUserPrompt(
  alert: ScoredAlert,
  market: Market,
  evidence: EvidenceItem[],
  opciones: {
    urlsInternas?: Array<{ url: string; title: string }>;
    comparativa?: boolean;
    terminologia?: { usar: string[]; nunca: string[] };
    /** Secundarias que el brief debe repartir entre sus secciones. */
    secundarias?: string[];
    /** Corrección al vuelo cuando el esqueleto anterior no respondía a la consulta. */
    enfasis?: string;
  } = {},
): string {
  const lines: string[] = [];
  lines.push(`MERCADO: ${market.countryCode} (${market.locale}) · tono: ${market.tone.person}, ${market.tone.register}`);
  lines.push(`URL: ${alert.url}`);
  if (opciones.enfasis) {
    lines.push('');
    lines.push(`CORRECCIÓN OBLIGATORIA: ${opciones.enfasis}`);
  }
  const secundarias = (opciones.secundarias ?? []).map((x) => x.trim()).filter(Boolean);
  if (secundarias.length > 0) {
    lines.push(`KEYWORDS SECUNDARIAS A ASIGNAR (cada una a una sola sección): ${secundarias.map((x) => `«${x}»`).join(' · ')}`);
  }
  const consultaObjetivo =
    (alert as { signals?: { query?: string } }).signals?.query ?? alert.demand?.primaryQuery ?? null;
  if (consultaObjetivo) {
    lines.push(`CONSULTA OBJETIVO: «${consultaObjetivo}»`);
    lines.push(
      '- El título, el H1 y el primer bloque responden a ESA consulta. No cambies de tema aunque la evidencia traiga otros datos: si un dato no sirve para responderla, no entra.',
    );
  }
  lines.push(`SEÑAL DETECTADA: ${alert.kind} (${alert.severity})`);
  lines.push(`ACCIÓN PROPUESTA POR EL MOTOR: ${alert.action}`);
  lines.push('');
  lines.push('EVIDENCIA DISPONIBLE (estos son los ÚNICOS IDs citables):');
  for (const e of evidence) lines.push(`- ${e.id} → ${e.label}: ${e.value}`);
  const bloqueTerm = bloqueTerminologia(opciones.terminologia, market.countryCode);
  if (bloqueTerm) {
    lines.push('');
    lines.push(bloqueTerm);
  }
  const urls = opciones.urlsInternas ?? [];
  if (urls.length > 0) {
    lines.push('');
    lines.push('URLS INTERNAS REALES DE ESTE MERCADO (las únicas que puedes usar en interlinks):');
    for (const u of urls) lines.push(`- ${u.url} → ${u.title}`);
  }
  lines.push('');
  lines.push('TAREA: explica la causa probable y arma el brief de intervención con su esqueleto.');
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
  "outline": [{ "h2": "encabezado propuesto", "purpose": "qué resuelve", "h3": ["subtítulo dentro de esa sección"], "keywords": ["keyword secundaria que se resuelve AQUÍ"] }],
  "productosComparados": ["nombre comercial del producto comparado"],
  "interlinks": [{ "anchor": "texto ancla de 2-5 palabras", "url": "una URL de la lista de internas", "motivo": "por qué enlaza ahí" }],
  "faqs": ["pregunta frecuente a responder"],
  "leadMagnet": "herramienta concreta que convendría construir para este tema: nombre + qué calcula o resuelve (aunque no exista todavía)",
  "missingData": ["dato que falta para decidir mejor"]
}`);
  lines.push('');
  lines.push('REGLAS DEL ESQUELETO');
  lines.push('- 4 a 6 H2, en el orden en que deben aparecer. El primero responde la consulta sin rodeos.');
  lines.push(
    '- leadMagnet: propone SIEMPRE una herramienta concreta para este tema (calculadora, plantilla, checklist o generador) con nombre propio y lo que resuelve. Es una propuesta para el equipo, no se menciona en el artículo. Usa null solo si el tema no admite ninguna.',
  );
  lines.push('- Al menos 3 H2 llevan H3 (uno o dos cada uno). Sin H3 el brief no se acepta.');
  if ((opciones.secundarias ?? []).length > 0) {
    lines.push(
      '- Cada keyword secundaria de la lista se asigna en "keywords" a UNA sola sección: la que de verdad la resuelve. ' +
        'Ninguna se repite entre secciones y ninguna se queda sin asignar. No inventes secundarias nuevas.',
    );
  }
  lines.push('- NO propongas «Preguntas frecuentes»: esa sección la construye el sistema con "faqs".');
  lines.push('- "productosComparados" solo si el artículo compara productos: 2 a 4 nombres comerciales, sin URLs.');
  lines.push(urls.length > 0
    ? '- "interlinks": exactamente 2 o 3, con URL copiada de la lista de internas. Texto ancla descriptivo, nunca «clic aquí».'
    : '- "interlinks": 2 o 3 con texto ancla descriptivo y motivo.');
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

/**
 * El brief solo puede pedir lo que se le autorizó. Si asigna frases propias
 * («obligación libro diario SENIAT»), el validador las exige y el redactor
 * nunca las vio: el artículo se rechaza por algo que nadie pidió. Se quedan
 * solo las secundarias aprobadas, con su forma exacta.
 *
 * Devuelve las descartadas para poder dejarlas en el log.
 */
export function filtrarAsignadas(outline: BriefOutline[], secundarias: string[] | undefined): string[] {
  const norm = (t: string): string =>
    t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const aprobadas = new Set((secundarias ?? []).map(norm));
  const inventadas: string[] = [];
  for (const sec of outline) {
    const antes = sec.keywords;
    sec.keywords = antes.filter((k) => aprobadas.has(norm(k)));
    inventadas.push(...antes.filter((k) => !aprobadas.has(norm(k))));
  }
  return inventadas;
}

export function validateBrief(
  raw: unknown,
  validIds: Set<string>,
  opciones: { urlsPermitidas?: Set<string>; comparativa?: boolean; secundarias?: string[] } = {},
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
      return {
        h2: h2.trim(),
        purpose: typeof purpose === 'string' ? purpose : '',
        h3: asStringArray((h as Record<string, unknown>).h3).map((x) => x.trim()),
        keywords: asStringArray((h as Record<string, unknown>).keywords).map((x) => x.trim()).filter((x) => x !== ''),
      };
    })
    .filter((x): x is BriefOutline => x !== null);

  // El esqueleto es lo que hace escribible el brief: sin H2 no hay contrato que
  // seguir y el redactor vuelve a improvisar la estructura.
  if (outline.length < 3) {
    errors.push(`el outline necesita al menos 3 H2 (tiene ${outline.length})`);
  }
  const repetidos = outline.map((x) => x.h2.toLowerCase()).filter((x, i, all) => all.indexOf(x) !== i);
  if (repetidos.length > 0) errors.push(`H2 repetidos en el outline: ${[...new Set(repetidos)].join(', ')}`);
  if (outline.some((x) => /preguntas frecuentes/i.test(x.h2))) {
    // El sistema construye esa sección desde `faqs`; si el brief la propone, el
    // artículo acaba con dos y el validador lo rechaza.
    errors.push('el outline no debe incluir «Preguntas frecuentes»: esa sección la construye el sistema');
  }
  // Cada secundaria, en una sola sección. Repartirlas por todo el artículo es
  // sobreoptimizar; dejarlas sin sección es prometer algo que nadie escribirá.
  const normSec = (t: string): string =>
    t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

  // El brief solo puede pedir lo que se le autorizó: se descartan las frases
  // propias antes de validar el reparto por sección.
  const inventadas = filtrarAsignadas(outline, opciones.secundarias);
  if (inventadas.length > 0) {
    console.log(`  brief: se descartan keywords no aprobadas: ${inventadas.join(' · ')}`);
  }

  for (const sec of opciones.secundarias ?? []) {
    const buscada = normSec(sec);
    const secciones = new Set(outline.filter((x) => x.keywords.some((k) => normSec(k) === buscada)).map((x) => x.h2));
    if (secciones.size === 0) {
      errors.push(`la keyword secundaria «${sec}» no está asignada a ninguna sección`);
    } else if (secciones.size > 1) {
      errors.push(`la keyword secundaria «${sec}» está asignada a ${secciones.size} secciones: debe ir en una sola`);
    }
  }

  if (outline.length > 0 && !outline.some((x) => x.h3.length > 0)) {
    errors.push('el outline no propone ningún H3 dentro de sus secciones');
  }

  const urlsPermitidas = opciones.urlsPermitidas;
  const interlinks = (Array.isArray(o.interlinks) ? o.interlinks : [])
    .map((l) => {
      if (typeof l !== 'object' || l === null) return null;
      const anchor = (l as Record<string, unknown>).anchor;
      const url = (l as Record<string, unknown>).url;
      const motivo = (l as Record<string, unknown>).motivo;
      if (typeof anchor !== 'string' || anchor.trim() === '' || typeof url !== 'string' || url.trim() === '') return null;
      return { anchor: anchor.trim(), url: url.trim(), motivo: typeof motivo === 'string' ? motivo : '' };
    })
    .filter((x): x is BriefInterlink => x !== null);

  // Un enlace interno inventado no es un enlace: rompe la navegación del blog.
  if (urlsPermitidas && urlsPermitidas.size > 0) {
    const fuera = interlinks.filter((l) => !urlsPermitidas.has(l.url));
    if (fuera.length > 0) {
      errors.push(`interlinks fuera de la lista de URLs reales: ${fuera.map((l) => l.url).join(', ')}`);
    }
    if (interlinks.length < 2) errors.push(`faltan interlinks: 2 como mínimo (hay ${interlinks.length})`);
  }

  const productosComparados = asStringArray(o.productosComparados).map((p) => p.trim()).filter((p) => p !== '');
  if (opciones.comparativa) {
    if (productosComparados.length < 2) errors.push('una comparativa necesita al menos 2 productos en «productosComparados»');
    if (productosComparados.length > 4) errors.push('una comparativa no debe listar más de 4 productos');
  }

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
      productosComparados,
      interlinks,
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
  // Última red: una respuesta cortada por el límite de tokens. Se cierra el JSON
  // en el último valor completo en vez de perder la corrida del mercado.
  return repararTruncado(text);
}

/** Cierra comillas y llaves abiertas. `null` si el desbalance es imposible. */
function cerrarBalance(t: string): string | null {
  const pila: string[] = [];
  let enTexto = false;
  let escape = false;
  for (const ch of t) {
    if (enTexto) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') enTexto = false;
      continue;
    }
    if (ch === '"') enTexto = true;
    else if (ch === '{' || ch === '[') pila.push(ch);
    else if (ch === '}' || ch === ']') {
      const abre = pila.pop();
      if ((ch === '}' && abre !== '{') || (ch === ']' && abre !== '[')) return null;
    }
  }
  let s = t;
  if (enTexto) s += '"';
  for (let i = pila.length - 1; i >= 0; i--) s += pila[i] === '{' ? '}' : ']';
  return s;
}

/**
 * JSON cortado a media respuesta: se prueban cortes en cada coma, del final
 * hacia atrás, y se cierra el objeto en el último punto válido.
 */
export function repararTruncado(text: string): unknown | null {
  const desde = text.indexOf('{');
  if (desde === -1) return null;
  const cuerpo = text.slice(desde).replace(/```[\s\S]*$/, '').trimEnd();

  const intentar = (trozo: string): unknown | null => {
    const cerrado = cerrarBalance(trozo);
    if (!cerrado) return null;
    try {
      return JSON.parse(cerrado);
    } catch {
      return null;
    }
  };

  const directo = intentar(cuerpo);
  if (directo) return directo;

  for (let corte = cuerpo.lastIndexOf(','); corte > 0; corte = cuerpo.lastIndexOf(',', corte - 1)) {
    const r = intentar(cuerpo.slice(0, corte));
    if (r) return r;
  }
  return null;
}

export type Completer = (cfg: LlmConfig, req: Parameters<typeof complete>[1]) => Promise<LlmResponse>;

export async function generateBrief(
  cfg: LlmConfig,
  alert: ScoredAlert,
  market: Market,
  completer: Completer = complete,
  opciones: {
    urlsInternas?: Array<{ url: string; title: string }>;
    comparativa?: boolean;
    terminologia?: { usar: string[]; nunca: string[] };
    secundarias?: string[];
    /** Criterios de revisión del mercado (ver src/editorial/controles.ts). */
    controles?: string;
    /** Corrección al vuelo cuando el esqueleto anterior no respondía a la consulta. */
    enfasis?: string;
  } = {},
): Promise<BriefResult> {
  const evidence = buildEvidence(alert);
  // Las únicas URLs internas que el brief puede elegir: las del inventario real
  // del mercado. Un enlace inventado rompe la navegación del blog.
  const urlsInternas = (opciones.urlsInternas ?? []).slice(0, 8);
  const enfasis = opciones.enfasis;
  const urlsPermitidas = new Set(urlsInternas.map((u) => u.url));
  const validIds = new Set(evidence.map((e) => e.id));
  const secundarias = (opciones.secundarias ?? []).map((x) => x.trim()).filter(Boolean);
  const opcionesValidacion = {
    ...(urlsPermitidas.size > 0 ? { urlsPermitidas } : {}),
    ...(opciones.comparativa ? { comparativa: true } : {}),
    ...(secundarias.length > 0 ? { secundarias } : {}),
  };
  const pedir = (extra = ''): string =>
    `${buildUserPrompt(alert, market, evidence, {
      urlsInternas,
      comparativa: opciones.comparativa === true,
      ...(opciones.terminologia ? { terminologia: opciones.terminologia } : {}),
      ...(secundarias.length > 0 ? { secundarias } : {}),
      ...(enfasis ? { enfasis } : {}),
    })}${extra}`;

  const llm = await completer(cfg, {
    system: opciones.controles ? `${SYSTEM}\n\n${opciones.controles}` : SYSTEM,
    user: pedir(),
    // El brief es una decisión estructurada sobre datos que ya vienen dados: no
    // necesita razonamiento extendido. Medido: con razonamiento alto costaba
    // ~5.500 tokens; apagado, ~1.500. Es el 30 % del coste de cada artículo.
    level: 'low',
    json: true,
    temperature: 0.2,
    etiqueta: 'brief',
    maxTokens: 9000,
  });

  if (!llm.ok) return { ok: false, rejectedClaims: [], avisos: [], evidence, llm, error: llm.error };

  let parsed = extractJson(llm.text);
  if (parsed === null) {
    // Si ni el cierre por balance salva la respuesta, se pide una vez más. Antes
    // esto se llevaba por delante el día entero del mercado (MX, 2026-11-14).
    const reintento = await completer(cfg, {
      system: SYSTEM,
      user: pedir(
        '\n\nCORRECCIÓN OBLIGATORIA: la respuesta anterior no fue JSON válido (llegó cortada o con texto alrededor). Devuelve SOLO el objeto JSON completo, sin explicación antes ni después.',
      ),
      level: 'low',
      json: true,
      temperature: 0.2,
      etiqueta: 'brief-reintento',
      maxTokens: 12000,
    });
    if (reintento.ok) parsed = extractJson(reintento.text);
    if (parsed === null) {
      return {
        ok: false,
        rejectedClaims: [],
        avisos: [],
        evidence,
        llm: reintento.ok ? reintento : llm,
        error: `el modelo no devolvió JSON válido tras dos intentos. Inicio de la respuesta: ${llm.text.slice(0, 200).replace(/\s+/g, ' ')}`,
      };
    }
  }

  const { brief, rejectedClaims, errors } = validateBrief(parsed, validIds, opcionesValidacion);
  if (brief) return { ok: true, brief, rejectedClaims, avisos: avisosDe(brief), evidence, llm };

  // Un error de etiqueta o de estructura no justifica perder la corrida: se pide
  // corregir solo eso, una vez. Cualquier otro fallo (afirmaciones sin
  // evidencia) no se reintenta: volver a preguntar produce otra invención más
  // cara.
  const corregible =
    errors.length > 0 &&
    errors.every((e) => /^recommendedType inválido|^el outline|^H2 repetidos|^interlinks|^faltan interlinks|^una comparativa|^la keyword secundaria/.test(e));
  if (corregible) {
    const correccion = await completer(cfg, {
      system: SYSTEM,
      user: pedir(
        `\n\nCORRECCIÓN OBLIGATORIA (devuelve el mismo JSON, cambiando solo lo que falla):\n- ${errors.join('\n- ')}`,
      ),
      level: 'low',
      json: true,
      temperature: 0,
      etiqueta: 'brief-correccion',
      maxTokens: 9000,
    });
    if (correccion.ok) {
      const segundo = extractJson(correccion.text);
      if (segundo !== null) {
        const r2 = validateBrief(segundo, validIds, opcionesValidacion);
        if (r2.brief) return { ok: true, brief: r2.brief, rejectedClaims: r2.rejectedClaims, avisos: avisosDe(r2.brief), evidence, llm: correccion };
        return { ok: false, rejectedClaims: r2.rejectedClaims, avisos: [], evidence, llm: correccion, error: r2.errors.join(' | ') };
      }
    }
  }

  return { ok: false, rejectedClaims, avisos: [], evidence, llm, error: errors.join(' | ') };
}

/** Lo que cumple el contrato pero conviene dejar dicho en el log. */
function avisosDe(b: Brief): string[] {
  const avisos: string[] = [];
  const largos = b.outline.filter((x) => x.h2.length > 70);
  if (largos.length > 0) avisos.push(`H2 demasiado largo para el SERP: ${largos.map((x) => `${x.h2} (${x.h2.length})`).join(', ')}`);
  if (b.outline.length < 4) avisos.push(`outline corto: ${b.outline.length} H2`);
  if (b.faqs.length < 3) avisos.push(`pocas preguntas frecuentes: ${b.faqs.length}`);
  return avisos;
}
