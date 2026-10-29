/**
 * Conector DataForSEO — fuente primaria de demanda y SERP.
 *
 * Autenticación: HTTP Basic con DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD.
 * Todas las llamadas pasan por el guardia de mutación.
 *
 * Reglas del proyecto que este módulo respeta:
 *  - Los Trends NUNCA se presentan como volumen (son popularidad relativa).
 *  - La competencia de Google Ads NO es dificultad SEO: son campos distintos
 *    y se persisten distinto.
 *  - Cada respuesta guarda fecha, mercado, idioma y el costo de la llamada.
 */

import { guardedFetch } from './guard.ts';

const API = 'https://api.dataforseo.com/v3';

export type DfsCredentials = { login: string; password: string };

export type VolumeRow = {
  keyword: string;
  searchVolume: number | null;
  cpc: number | null;
  competition: number | null;
  competitionLevel: string | null;
  monthlySearches: Array<{ year: number; month: number; volume: number }>;
};

export type VolumeResult = {
  ok: boolean;
  rows: VolumeRow[];
  cost: number;
  error?: string;
  /** Consultas descartadas por no cumplir el contrato del proveedor. */
  skipped: string[];
};

/** DataForSEO rechaza el lote entero si una sola keyword supera 10 palabras. */
export const MAX_WORDS_PER_KEYWORD = 10;
const CHUNK_SIZE = 200;

/** Separa lo que el proveedor acepta de lo que rechazaría. */
export function partitionKeywords(keywords: string[]): { usable: string[]; skipped: string[] } {
  const normalized = [...new Set(keywords.map((k) => k.replace(/\s+/g, ' ').trim()).filter(Boolean))];
  return {
    usable: normalized.filter((k) => k.split(' ').length <= MAX_WORDS_PER_KEYWORD),
    skipped: normalized.filter((k) => k.split(' ').length > MAX_WORDS_PER_KEYWORD),
  };
}

export type SerpItem = {
  position: number;
  url: string;
  domain: string;
  title: string;
  isAlegra: boolean;
};

export type SerpResult = {
  ok: boolean;
  items: SerpItem[];
  peopleAlsoAsk: string[];
  cost: number;
  error?: string;
};

export function readCredentials(env: NodeJS.ProcessEnv = process.env): DfsCredentials {
  const login = env.DATAFORSEO_LOGIN;
  const password = env.DATAFORSEO_PASSWORD;
  if (!login || !password) {
    throw new Error('Faltan DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD en el entorno');
  }
  return { login, password };
}

function authHeader(creds: DfsCredentials): string {
  return `Basic ${Buffer.from(`${creds.login}:${creds.password}`).toString('base64')}`;
}

type DfsEnvelope = {
  status_code?: number;
  status_message?: string;
  cost?: number;
  tasks?: Array<{
    status_code?: number;
    status_message?: string;
    result?: unknown[];
  }>;
};

async function post(
  path: string,
  body: unknown,
  creds: DfsCredentials,
): Promise<{ ok: boolean; json?: DfsEnvelope; error?: string; cost: number }> {
  const res = await guardedFetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      Authorization: authHeader(creds),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 300)}`, cost: 0 };
  }

  const json = (await res.json()) as DfsEnvelope;
  const cost = Number(json.cost ?? 0);
  const taskStatus = json.tasks?.[0]?.status_code;
  if (json.status_code !== 20000 || (taskStatus !== undefined && taskStatus !== 20000)) {
    return {
      ok: false,
      error: `${json.status_code ?? '?'} ${json.status_message ?? ''} / task ${taskStatus ?? '?'} ${json.tasks?.[0]?.status_message ?? ''}`.trim(),
      cost,
    };
  }
  return { ok: true, json, cost };
}

/**
 * Volumen de búsqueda de Google Ads.
 *
 * Dos defensas aprendidas en producción:
 *  1. Una keyword de más de 10 palabras hace fallar el lote ENTERO con
 *     `40501 Keyword text has too many words`. Se filtran antes de enviar
 *     (son preguntas largas de GSC, no cabezas de búsqueda).
 *  2. Se envía en trozos: si un trozo falla, los demás se conservan.
 */
export async function searchVolume(
  keywords: string[],
  opts: { locationName: string; languageCode: string; creds: DfsCredentials },
): Promise<VolumeResult> {
  const { usable, skipped } = partitionKeywords(keywords);

  if (usable.length === 0) return { ok: true, rows: [], cost: 0, skipped };

  const rows: VolumeRow[] = [];
  const errors: string[] = [];
  let cost = 0;

  for (let i = 0; i < usable.length; i += CHUNK_SIZE) {
    const chunk = usable.slice(i, i + CHUNK_SIZE);
    const res = await post(
      '/keywords_data/google_ads/search_volume/live',
      [{ keywords: chunk, location_name: opts.locationName, language_code: opts.languageCode }],
      opts.creds,
    );
    cost += res.cost;

    if (!res.ok || !res.json) {
      errors.push(res.error ?? 'respuesta vacía');
      continue;
    }

    const raw = (res.json.tasks?.[0]?.result ?? []) as Array<Record<string, unknown>>;
    for (const r of raw) {
      rows.push({
        keyword: String(r.keyword ?? ''),
        searchVolume: r.search_volume === null || r.search_volume === undefined ? null : Number(r.search_volume),
        cpc: r.cpc === null || r.cpc === undefined ? null : Number(r.cpc),
        // Ojo: "competition" es competencia publicitaria, NO dificultad SEO.
        competition: r.competition === null || r.competition === undefined ? null : Number(r.competition),
        competitionLevel:
          r.competition_level === null || r.competition_level === undefined ? null : String(r.competition_level),
        monthlySearches: Array.isArray(r.monthly_searches)
          ? (r.monthly_searches as Array<Record<string, unknown>>).map((m) => ({
              year: Number(m.year ?? 0),
              month: Number(m.month ?? 0),
              volume: Number(m.search_volume ?? 0),
            }))
          : [],
      });
    }
  }

  return {
    ok: errors.length === 0,
    rows,
    cost,
    skipped,
    ...(errors.length > 0 ? { error: errors.join(' | ') } : {}),
  };
}

/** SERP orgánica en vivo, con People Also Ask cuando el proveedor lo devuelve. */
export async function serpOrganic(
  keyword: string,
  opts: {
    locationName: string;
    languageCode: string;
    depth?: number;
    creds: DfsCredentials;
  },
): Promise<SerpResult> {
  const { ok, json, error, cost } = await post(
    '/serp/google/organic/live/advanced',
    [
      {
        keyword,
        location_name: opts.locationName,
        language_code: opts.languageCode,
        depth: Math.min(Math.max(opts.depth ?? 10, 10), 100),
        people_also_ask_click_depth: 2,
      },
    ],
    opts.creds,
  );
  if (!ok || !json) return { ok: false, items: [], peopleAlsoAsk: [], cost, error: error ?? 'respuesta vacía' };

  const result = (json.tasks?.[0]?.result ?? []) as Array<Record<string, unknown>>;
  const first = result[0] ?? {};
  const items = ((first.items ?? []) as Array<Record<string, unknown>>).filter((i) => i.type === 'organic');

  const paa: string[] = [];
  for (const i of (first.items ?? []) as Array<Record<string, unknown>>) {
    if (i.type !== 'people_also_ask') continue;
    for (const exp of (i.items ?? []) as Array<Record<string, unknown>>) {
      const title = exp.title ?? (exp.expanded_element as Record<string, unknown> | undefined)?.title;
      if (typeof title === 'string') paa.push(title);
    }
  }

  return {
    ok: true,
    items: items.map((i) => {
      const url = String(i.url ?? '');
      let domain = '';
      try {
        domain = new URL(url).hostname;
      } catch {
        domain = '';
      }
      return {
        position: Number(i.rank_absolute ?? i.rank_group ?? 0),
        url,
        domain,
        title: String(i.title ?? ''),
        isAlegra: domain.includes('alegra.com'),
      };
    }),
    peopleAlsoAsk: paa,
    cost,
  };
}
