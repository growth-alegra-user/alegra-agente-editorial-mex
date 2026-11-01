/**
 * Completitud editorial y forma del artículo.
 *
 * Regla del equipo: una entrada se juzga por lo que **cubre**, no por cuántos
 * caracteres tiene. El conteo de palabras se informa, pero no decide: lo que
 * decide es que estén todos los bloques que la intención exige.
 *
 * La forma (pilar o satélite) se deduce de la estructura y de las keywords, no
 * de lo que diga el modelo.
 */

import type { DraftContent } from './render.ts';

export type ArticleShape = 'pilar' | 'satelite';

export type ShapeDecision = {
  shape: ArticleShape;
  score: number;
  reasons: string[];
};

/** Palabras significativas de una keyword, sin stopwords ni números sueltos. */
function tokens(text: string): string[] {
  const stop = new Set(['de', 'la', 'el', 'los', 'las', 'un', 'una', 'y', 'o', 'en', 'para', 'por', 'con', 'sin', 'que', 'como', 'del', 'al', 'tu', 'su', 'más']);
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !stop.has(t) && !/^\d+$/.test(t));
}

/**
 * Pilar: cubre un tema entero y enlaza hacia abajo.
 * Satélite: responde una consulta concreta y enlaza hacia arriba.
 */
export function classifyShape(d: DraftContent): ShapeDecision {
  const reasons: string[] = [];
  let score = 0;

  if (d.articleType) {
    reasons.push(`el contenido declara ser «${d.articleType}»`);
    return { shape: d.articleType, score: 10, reasons };
  }

  const kwTokens = tokens(d.primaryKeyword).length;
  if (kwTokens <= 2) {
    score += 1;
    reasons.push('la keyword principal es corta (cabeza de tema)');
  }
  if (d.secondaryKeywords.length >= 5) {
    score += 2;
    reasons.push(`cubre ${d.secondaryKeywords.length} keywords secundarias`);
  }
  if (d.sections.length >= 6) {
    score += 2;
    reasons.push(`${d.sections.length} secciones: alcance de tema completo`);
  }
  if (d.faqs.length >= 4) {
    score += 1;
    reasons.push(`${d.faqs.length} preguntas frecuentes`);
  }
  const tieneActivo = d.sections.some((s) => s.component && ['table', 'steps', 'tip'].includes(s.component.type));
  if (tieneActivo) {
    score += 1;
    reasons.push('incluye un activo diferencial en el cuerpo');
  }

  const shape: ArticleShape = score >= 4 ? 'pilar' : 'satelite';
  reasons.push(shape === 'pilar' ? 'se trata como pilar' : 'se trata como satélite');
  return { shape, score, reasons };
}

export type CompletenessResult = {
  ok: boolean;
  shape: ArticleShape;
  missing: string[];
  metrics: { sections: number; faqs: number; interlinks: number; hasAsset: boolean };
};

/**
 * Qué debe tener cada forma. Si falta algo, se dice qué y por qué: el modelo
 * recibe estos mensajes como correcciones accionables.
 */
const EXIGENCIAS: Record<ArticleShape, { secciones: number; faqs: number; interlinks: number; activo: boolean }> = {
  pilar: { secciones: 7, faqs: 5, interlinks: 3, activo: true },
  // Un satélite con tres secciones no cubre la intención: el lector se va a la
  // competencia. Cinco secciones es el mínimo para posicionar un tema concreto.
  satelite: { secciones: 5, faqs: 3, interlinks: 2, activo: false },
};

export function checkCompleteness(
  d: DraftContent,
  html: string,
  opts: { requiereLeadMagnet?: boolean } = {},
): CompletenessResult {
  const { shape } = classifyShape(d);
  const req = EXIGENCIAS[shape];
  const missing: string[] = [];

  if (d.sections.length < req.secciones) {
    missing.push(`un artículo ${shape} necesita al menos ${req.secciones} secciones H2 (tiene ${d.sections.length})`);
  }
  if (d.faqs.length < req.faqs) {
    missing.push(`faltan preguntas frecuentes: ${req.faqs} como mínimo para un ${shape} (tiene ${d.faqs.length})`);
  }

  const interlinks = (html.match(/href="https:\/\/blog\.alegra\.com[^"]*"/g) ?? []).length;
  if (interlinks < req.interlinks) {
    missing.push(`enlaces internos insuficientes: ${req.interlinks} como mínimo (tiene ${interlinks})`);
  }

  const seccionesVacias = d.sections.filter((s) => s.paragraphs.filter((p) => p.trim().length > 40).length === 0);
  if (seccionesVacias.length > 0) {
    missing.push(`${seccionesVacias.length} sección(es) sin desarrollo real: cada H2 necesita al menos un párrafo de contenido`);
  }

  const tieneActivo = d.sections.some((s) => s.component && ['table', 'steps', 'tip'].includes(s.component.type));
  if (req.activo && !tieneActivo) {
    missing.push('un pilar necesita un activo diferencial en el cuerpo: tabla comparativa, pasos o #TipAlegra');
  }

  // Tarjetas que estructuran el texto: sin ellas son párrafos corridos.
  const tarjetas = d.sections.filter((s) => s.component && ['table', 'steps', 'tip', 'cards'].includes(s.component.type)).length;
  const minimoTarjetas = req.activo ? 3 : 2;
  if (tarjetas < minimoTarjetas) {
    missing.push(`faltan tarjetas que estructuren el texto: ${minimoTarjetas} como mínimo (tiene ${tarjetas})`);
  }

  if (!d.ficha || d.ficha.items.length < 2) {
    missing.push('falta la ficha de datos clave (2-4 cifras) antes del primer H2');
  }
  // El activo de conversión solo se exige si el mercado tiene una herramienta
  // verificada. Sin ella, pedirlo obliga a prometer algo que no existe.
  if (opts.requiereLeadMagnet !== false && !d.leadMagnet) {
    missing.push('falta el activo de conversión (lead magnet)');
  }

  return {
    ok: missing.length === 0,
    shape,
    missing,
    metrics: { sections: d.sections.length, faqs: d.faqs.length, interlinks, hasAsset: tieneActivo },
  };
}
