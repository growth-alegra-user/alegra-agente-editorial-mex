/**
 * Ahrefs — volumen, dificultad y SERP.
 *
 * Sustituye al proveedor anterior en el ciclo: la cuenta de Ahrefs ya está pagada, así
 * que el coste marginal es en unidades, no en dólares. Cada fila cuesta ~42
 * unidades (medido) y el plan tiene 2 millones al año.
 *
 * Si no hay token, el ciclo sigue funcionando: se devuelve `ok: false` y quien
 * llama cae al proveedor anterior o sigue sin volumen.
 */

const BASE = 'https://api.ahrefs.com/v3';

import { guardedFetch } from './guard.ts';

export type AhrefsKeyword = {
  keyword: string;
  volume: number | null;
  difficulty: number | null;
  trafficPotential: number | null;
  cpc: number | null;
  intents: string[];
};

export type AhrefsResult<T> = { ok: boolean; rows: T[]; units: number; error?: string };

const token = (): string => (process.env.AHREFS_API_TOKEN ?? '').trim();

export const ahrefsDisponible = (): boolean => token().length > 0;

const pedir = async (ruta: string, params: Record<string, string>): Promise<{ ok: boolean; cuerpo: unknown; units: number; error?: string }> => {
  const url = new URL(`${BASE}/${ruta}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await guardedFetch(url.toString(), {
    headers: { Authorization: `Bearer ${token()}`, Accept: 'application/json' },
  });
  const texto = await res.text();
  if (!res.ok) {
    return { ok: false, cuerpo: null, units: 0, error: `HTTP ${res.status}: ${texto.slice(0, 200)}` };
  }
  const j = JSON.parse(texto) as { keywords?: unknown[]; serp?: unknown[]; pages?: unknown[]; apiUsageCosts?: { units_cost_total_actual?: number } };
  return { ok: true, cuerpo: j, units: j.apiUsageCosts?.units_cost_total_actual ?? 0 };
};

/** Código de país de Ahrefs a partir del mercado. */
export const paisAhrefs = (marketId: string): string =>
  ({ mx: 'mx', pa: 'pa', ve: 've', co: 'co', cr: 'cr', do: 'do', es: 'es' } as Record<string, string>)[marketId] ?? 'mx';

/** Volumen y dificultad de una lista de consultas: UNA sola petición. */
export async function keywordOverview(keywords: string[], marketId: string): Promise<AhrefsResult<AhrefsKeyword>> {
  if (!ahrefsDisponible() || keywords.length === 0) return { ok: false, rows: [], units: 0, error: 'sin token de Ahrefs' };

  const r = await pedir('keywords-explorer/overview', {
    keywords: keywords.join(','),
    country: paisAhrefs(marketId),
    select: 'keyword,volume,difficulty,traffic_potential,intents,cpc',
    limit: String(Math.max(keywords.length, 10)),
  });
  if (!r.ok) return { ok: false, rows: [], units: 0, error: r.error };

  const lista = (r.cuerpo as { keywords?: Array<Record<string, unknown>> }).keywords ?? [];
  const rows: AhrefsKeyword[] = lista.map((k) => {
    const intents = (k.intents ?? {}) as Record<string, boolean>;
    return {
      keyword: String(k.keyword ?? ''),
      volume: typeof k.volume === 'number' ? k.volume : null,
      difficulty: typeof k.difficulty === 'number' ? k.difficulty : null,
      trafficPotential: typeof k.traffic_potential === 'number' ? k.traffic_potential : null,
      cpc: typeof k.cpc === 'number' ? k.cpc : null,
      intents: Object.entries(intents).filter(([, v]) => v).map(([n]) => n),
    };
  });
  return { ok: true, rows, units: r.units };
}

/** Top de Google para una consulta, con posición, URL y contexto del resultado. */
export type SerpItem = {
  url: string;
  position: number;
  /** `organic`, `sitelink` o `question`: un sitelink sobre un portal oficial es navegacional. */
  tipo: string | null;
  /** Autoridad del dominio que rankea: marca cuánto cuesta desplazarlo. */
  dr: number | null;
};

export async function serpTop(keyword: string, marketId: string, depth = 10): Promise<AhrefsResult<SerpItem>> {
  if (!ahrefsDisponible()) return { ok: false, rows: [], units: 0, error: 'sin token de Ahrefs' };

  const r = await pedir('serp-overview/serp-overview', {
    keyword,
    country: paisAhrefs(marketId),
    select: 'position,url,type,domain_rating',
    top_positions: String(depth),
  });
  if (!r.ok) return { ok: false, rows: [], units: 0, error: r.error };

  const lista = (r.cuerpo as { positions?: Array<Record<string, unknown>> }).positions ?? [];
  const rows: SerpItem[] = lista
    .map((s) => ({
      url: String(s.url ?? ''),
      position: Number(s.position ?? 0),
      tipo: typeof s.type === 'string' ? s.type : null,
      dr: typeof s.domain_rating === 'number' ? s.domain_rating : null,
    }))
    .filter((s) => s.url.length > 0 && s.position > 0)
    .sort((a, b) => a.position - b.position);
  return { ok: true, rows, units: r.units };
}

/**
 * Términos que Google sugiere para unas semillas, ordenados por volumen.
 *
 * Es la única forma de ver demanda que NO tenemos: Search Console solo muestra lo
 * que ya rozamos. Medido: `keywords` es la clave (con `keyword` responde 400) y
 * `order_by=volume:desc` funciona.
 */
export type TerminoDemanda = { keyword: string; volume: number | null; difficulty: number | null };

export async function matchingTerms(
  seeds: string[],
  marketId: string,
  limit = 20,
): Promise<AhrefsResult<TerminoDemanda>> {
  if (!ahrefsDisponible() || seeds.length === 0) return { ok: false, rows: [], units: 0, error: 'sin token de Ahrefs' };

  const r = await pedir('keywords-explorer/matching-terms', {
    keywords: seeds.join(','),
    country: paisAhrefs(marketId),
    select: 'keyword,volume,difficulty',
    order_by: 'volume:desc',
    limit: String(limit),
  });
  if (!r.ok) return { ok: false, rows: [], units: 0, error: r.error };

  const lista = (r.cuerpo as { keywords?: Array<Record<string, unknown>> }).keywords ?? [];
  const rows: TerminoDemanda[] = lista.map((k) => ({
    keyword: String(k.keyword ?? ''),
    volume: typeof k.volume === 'number' ? k.volume : null,
    difficulty: typeof k.difficulty === 'number' ? k.difficulty : null,
  }));
  return { ok: true, rows, units: r.units };
}

/**
 * Lectura editorial del SERP.
 *
 * Medido contra la API real: `type` llega **null** por REST (el MCP sí lo trae),
 * así que la señal que queda es `domain_rating`, que sí viene. Si el top 5 está
 * copado por dominios de autoridad, mejorar el título no mueve la aguja; la nota
 * lo dice para que quien lea el aviso no espere milagros de un cambio de meta.
 * Sin datos suficientes devuelve `null` y el ciclo decide como siempre.
 */
export function lecturaDelSerp(items: SerpItem[]): string | null {
  if (items.length === 0) return null;
  const host = (u: string): string => {
    try {
      return new URL(u).hostname;
    } catch {
      return u;
    }
  };
  const organicos = items
    .filter((i) => i.tipo !== 'sitelink' && i.dr !== null)
    .sort((a, b) => a.position - b.position);
  const fuertes = organicos.filter((i) => i.position <= 5 && (i.dr ?? 0) >= 80);
  if (fuertes.length >= 2) {
    const drs = fuertes.map((f) => f.dr as number);
    const rango = Math.min(...drs) === Math.max(...drs) ? `DR ${drs[0]}` : `DR ${Math.min(...drs)}-${Math.max(...drs)}`;
    return `SERP dominada por dominios de autoridad (${fuertes.length} en el top 5, ${rango})`;
  }
  const primero = organicos[0];
  if (primero?.tipo === 'question') return `respuesta directa en la SERP (${host(primero.url)})`;
  if (items.every((i) => i.tipo === 'sitelink')) return 'SERP sin resultados orgánicos: solo sitelinks';
  return null;
}
