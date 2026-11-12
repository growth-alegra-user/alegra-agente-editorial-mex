/**
 * ¿Ya existe una entrada que responda a esta búsqueda?
 *
 * Se resuelve con dos fuentes independientes y se exige evidencia explícita:
 *  1. SERP: si una URL del propio mercado aparece en el top 10 para la consulta.
 *  2. Inventario de WordPress: solapamiento entre la consulta y el título/slug.
 *
 * El veredicto es conservador: ante la duda, `PARCIAL`, que obliga a revisar a
 * una persona antes de crear contenido nuevo.
 */

export type InventoryItem = { url: string; slug: string; title: string; type?: string; modified?: string; date?: string };

/**
 * Un glosario define un término; no es un artículo que resuelva la demanda de una
 * consulta. No cuenta como cobertura: si la única pieza que «habla» del tema es
 * una ficha de glosario, el mercado sigue teniendo un hueco y hay que escribir el
 * artículo. Regla del proyecto, igual en todos los mercados.
 */
export const esEntradaDeGlosario = (type?: string): boolean => (type ?? '').trim().toLowerCase() === 'glosario';

export type CoverageCandidate = {
  url: string;
  title: string;
  source: 'SERP' | 'INVENTARIO';
  /** Posición en el SERP, si aplica. */
  serpRank: number | null;
  /** Proporción de palabras de la consulta presentes en el título/slug (0-1). */
  overlap: number;
  why: string;
};

export type CoverageVerdict = 'CUBIERTA' | 'PARCIAL' | 'SIN_COBERTURA';

export type CoverageResult = {
  query: string;
  verdict: CoverageVerdict;
  best: CoverageCandidate | null;
  candidates: CoverageCandidate[];
  /** Qué no se pudo comprobar y por qué. */
  limits: string[];
};

export const STOPWORDS = new Set([
  'de', 'la', 'el', 'los', 'las', 'un', 'una', 'y', 'o', 'en', 'para', 'por', 'con',
  'sin', 'que', 'como', 'cómo', 'del', 'al', 'se', 'su', 'es', 'más', 'mas', 'mi',
]);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t))
    // Los números sueltos (2026, 2025) no identifican un tema: un artículo de
    // Black Friday y una consulta sobre UVT no son el mismo contenido.
    .filter((t) => !/^\d+$/.test(t));
}

/** Proporción de palabras de la consulta que aparecen en el texto dado. */
export function overlapRatio(query: string, text: string): number {
  const q = [...new Set(tokens(query))];
  if (q.length === 0) return 0;
  const t = new Set(tokens(text));
  const hits = q.filter((w) => t.has(w)).length;
  if (hits === 0) return 0;
  return hits / q.length;
}

export function checkCoverage(input: {
  query: string;
  marketHost: string;
  marketPath: string;
  inventory: InventoryItem[];
  serpItems: Array<{ url: string; rank: number }>;
}): CoverageResult {
  const { query, marketHost, marketPath, inventory, serpItems } = input;
  const limits: string[] = [];
  const candidates: CoverageCandidate[] = [];

  // 1. SERP: ¿aparece una URL del propio mercado en el top consultado?
  for (const item of serpItems) {
    try {
      const u = new URL(item.url);
      if (u.host === marketHost && u.pathname.startsWith(marketPath)) {
        const found = inventory.find((i) => {
          try {
            return new URL(i.url).pathname.replace(/\/$/, '') === u.pathname.replace(/\/$/, '');
          } catch {
            return false;
          }
        });
        candidates.push({
          url: item.url,
          title: found?.title ?? u.pathname,
          source: 'SERP',
          serpRank: item.rank,
          overlap: overlapRatio(query, found?.title ?? u.pathname),
          why: `la URL del mercado aparece en la posición ${item.rank} del SERP para «${query}»`,
        });
      }
    } catch {
      /* URL ajena mal formada: se ignora */
    }
  }

  // 2. Inventario: solapamiento de título y slug.
  for (const item of inventory) {
    // Una ficha de glosario no cubre la consulta: define el término, no la
    // resuelve. Si el inventario solo tiene glosario, la decisión es crear.
    if (esEntradaDeGlosario(item.type)) continue;
    const o = Math.max(overlapRatio(query, item.title), overlapRatio(query, item.slug.replace(/-/g, ' ')));
    if (o >= 0.5) {
      candidates.push({
        url: item.url,
        title: item.title,
        source: 'INVENTARIO',
        serpRank: null,
        overlap: Number(o.toFixed(2)),
        why: `el título/slug comparte ${Math.round(o * 100)}% de las palabras de la consulta`,
      });
    }
  }

  if (serpItems.length === 0) {
    limits.push('SERP no devolvió resultados: la cobertura solo se evaluó por inventario');
  }
  if (inventory.length === 0) {
    limits.push('inventario vacío: no se pudo comprobar solapamiento por contenido');
  }
  limits.push('la comprobación usa título y slug, no el cuerpo del artículo');

  candidates.sort((a, b) => {
    if (a.serpRank !== null && b.serpRank !== null) return a.serpRank - b.serpRank;
    if (a.serpRank !== null) return -1;
    if (b.serpRank !== null) return 1;
    return b.overlap - a.overlap;
  });

  const best = candidates[0] ?? null;
  let verdict: CoverageVerdict = 'SIN_COBERTURA';
  if (best) {
    if (best.serpRank !== null) verdict = 'CUBIERTA';
    else if (best.overlap >= 0.6) verdict = 'CUBIERTA';
    else verdict = 'PARCIAL';
  }

  return { query, verdict, best, candidates, limits };
}

/** Traduce la cobertura a una decisión editorial con su motivo. */
export function decideFromCoverage(
  cov: CoverageResult,
  demand: { volume: number | null; minVolume: number },
): { decision: string; reason: string } {
  if (cov.verdict === 'CUBIERTA' && cov.best) {
    return {
      decision: 'INTERVENIR',
      reason: `${cov.best.url} ya responde a la consulta (${cov.best.why}). Mejorar lo existente antes de crear algo nuevo.`,
    };
  }
  if (cov.verdict === 'PARCIAL' && cov.best) {
    return {
      decision: 'INVESTIGAR',
      reason: `cobertura parcial en ${cov.best.url} (${cov.best.why}). Hay que leer la entrada antes de decidir si se amplía o se crea otra.`,
    };
  }
  if (demand.volume === null) {
    return {
      decision: 'NECESITA_DATOS',
      reason: 'sin cobertura en el blog y sin volumen verificado: no hay base para priorizar.',
    };
  }
  if (demand.volume < demand.minVolume) {
    return {
      decision: 'DESCARTAR',
      reason: `sin cobertura, pero el volumen (${demand.volume}) está por debajo del mínimo del mercado (${demand.minVolume}).`,
    };
  }
  return {
    decision: 'CREAR_CON_ACTIVO',
    reason: `sin cobertura en el blog y con ${demand.volume.toLocaleString('es-MX')} búsquedas/mes: hay hueco real que justifica una entrada nueva.`,
  };
}
