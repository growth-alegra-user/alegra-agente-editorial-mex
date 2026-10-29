/**
 * Conector GA4 — North Star Metric satélite: sesiones y sesiones con interacción.
 *
 * Los leads NO se miden aquí: llegan por formularios de HubSpot dentro de las
 * herramientas (calculadoras, descargables). Esa capa se conecta después.
 * Mientras tanto, este conector responde una sola pregunta por mercado:
 * cuántas sesiones y cuántas sesiones con interacción genera el blog.
 *
 * Los IDs de propiedad viven en `config/markets/<id>.json` (ga4PropertyId).
 */

import { guardedFetch } from './guard.ts';
import type { Window } from '../core/periods.ts';

const API = 'https://analyticsdata.googleapis.com/v1beta';

export type Ga4PageRow = {
  /** Ruta tal como la reporta GA4 (con slash inicial). */
  pagePath: string;
  sessions: number;
  engagedSessions: number;
  engagementRate: number;
};

export type Ga4MarketResult = {
  ok: boolean;
  propertyId: string;
  sessions: number;
  engagedSessions: number;
  engagementRate: number;
  pages: Map<string, Ga4PageRow>;
  pageCount: number;
  error?: string;
  httpStatus?: number;
};

type RunReportResponse = {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string }>;
    metricValues?: Array<{ value?: string }>;
  }>;
  metricHeaders?: Array<{ name?: string }>;
  error?: { code?: number; message?: string; status?: string };
};

/** Normaliza la ruta para cruzar con GSC y con las URLs del inventario. */
export function normalizePagePath(path: string): string {
  let p = path.split('?')[0] ?? path;
  p = p.split('#')[0] ?? p;
  p = p.toLowerCase();
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

export async function fetchMarketSessions(opts: {
  accessToken: string;
  propertyId: string;
  host: string;
  pathPrefix: string;
  window: Window;
}): Promise<Ga4MarketResult> {
  const { accessToken, propertyId, host, pathPrefix, window } = opts;
  const prefix = pathPrefix === '' ? '/' : pathPrefix;

  const body = {
    dateRanges: [{ startDate: window.start, endDate: window.end }],
    dimensions: [{ name: 'pagePath' }],
    metrics: [{ name: 'sessions' }, { name: 'engagedSessions' }, { name: 'engagementRate' }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          { filter: { fieldName: 'hostName', stringFilter: { matchType: 'EXACT', value: host } } },
          { filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: prefix } } },
        ],
      },
    },
    limit: 100_000,
    keepEmptyRows: false,
  };

  const res = await guardedFetch(`${API}/properties/${propertyId}:runReport`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    return {
      ok: false,
      propertyId,
      sessions: 0,
      engagedSessions: 0,
      engagementRate: 0,
      pages: new Map(),
      pageCount: 0,
      error: text.slice(0, 400),
      httpStatus: res.status,
    };
  }

  const json = (await res.json()) as RunReportResponse;
  if (json.error) {
    return {
      ok: false,
      propertyId,
      sessions: 0,
      engagedSessions: 0,
      engagementRate: 0,
      pages: new Map(),
      pageCount: 0,
      error: `${json.error.status ?? ''} ${json.error.message ?? ''}`.trim(),
    };
  }

  const headers = (json.metricHeaders ?? []).map((h) => h.name ?? '');
  const iSessions = headers.indexOf('sessions');
  const iEngaged = headers.indexOf('engagedSessions');
  const iRate = headers.indexOf('engagementRate');

  const pages = new Map<string, Ga4PageRow>();
  let sessions = 0;
  let engaged = 0;

  for (const row of json.rows ?? []) {
    const rawPath = row.dimensionValues?.[0]?.value ?? '';
    const get = (i: number): number => {
      const v = row.metricValues?.[i]?.value;
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };
    const s = iSessions >= 0 ? get(iSessions) : 0;
    const e = iEngaged >= 0 ? get(iEngaged) : 0;
    const r = iRate >= 0 ? get(iRate) : s > 0 ? e / s : 0;

    const key = normalizePagePath(rawPath);
    const known = pages.get(key);
    if (known) {
      known.sessions += s;
      known.engagedSessions += e;
      known.engagementRate = known.sessions > 0 ? known.engagedSessions / known.sessions : 0;
    } else {
      pages.set(key, { pagePath: key, sessions: s, engagedSessions: e, engagementRate: r });
    }
    sessions += s;
    engaged += e;
  }

  return {
    ok: true,
    propertyId,
    sessions,
    engagedSessions: engaged,
    engagementRate: sessions > 0 ? engaged / sessions : 0,
    pages,
    pageCount: pages.size,
  };
}
