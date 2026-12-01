/**
 * Conector Google Search Console — SOLO LECTURA.
 *
 * Autenticación con cuenta de servicio: se firma un JWT RS256 con node:crypto
 * y se canjea por access token. Sin librerías de Google, sin openssl, sin
 * dependencias externas.
 *
 * Este conector sólo expone consultas de lectura. No existe aquí ninguna
 * función que escriba, publique o modifique nada.
 */

import { createHash, createSign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GscRow } from '../core/types.ts';
import type { Window } from '../core/periods.ts';
import { guardedFetch } from './guard.ts';

const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly'];
export const SCOPE_GSC = SCOPES;
export const SCOPE_GA4 = ['https://www.googleapis.com/auth/analytics.readonly'];
const TOKEN_URI_DEFAULT = 'https://oauth2.googleapis.com/token';
const API = 'https://searchconsole.googleapis.com/webmasters/v3';

export type ServiceAccount = {
  client_email: string;
  private_key: string;
  token_uri: string;
  project_id?: string;
};

export type GscFetchResult = {
  ok: boolean;
  rows: GscRow[];
  error?: string;
  httpStatus?: number;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function loadServiceAccount(path: string): ServiceAccount {
  const raw = readFileSync(path, 'utf8');
  const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(`Cuenta de servicio inválida en ${path}: faltan client_email o private_key`);
  }
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, '\n'),
    token_uri: parsed.token_uri ?? TOKEN_URI_DEFAULT,
    ...(parsed.project_id ? { project_id: parsed.project_id } : {}),
  };
}

export function buildJwt(sa: ServiceAccount, nowSeconds: number, scopes: string[] = SCOPE_GSC): string {
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope: scopes.join(' '),
    aud: sa.token_uri,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
  const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = signer.sign(sa.private_key);
  return `${signingInput}.${b64url(signature)}`;
}

export async function getAccessToken(
  sa: ServiceAccount,
  now: Date = new Date(),
  scopes: string[] = SCOPE_GSC,
): Promise<string> {
  const assertion = buildJwt(sa, Math.floor(now.getTime() / 1000), scopes);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const res = await guardedFetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`No se pudo obtener access token (${res.status}): ${text.slice(0, 300)}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error('Respuesta de token sin access_token');
  return json.access_token;
}

export type QueryOptions = {
  accessToken: string;
  siteUrl: string;
  window: Window;
  dimensions: Array<'page' | 'query' | 'country' | 'device'>;
  /** Filtro de prefijo de ruta. Se valida después por host. */
  pageContains?: string;
  /** Consulta exacta (dimension query, operator equals). Solo lectura. */
  queryEquals?: string;
  rowLimit?: number;
  maxRows?: number;
};

export async function querySearchAnalytics(opts: QueryOptions): Promise<GscFetchResult> {
  const { accessToken, siteUrl, window, dimensions } = opts;
  const rowLimit = opts.rowLimit ?? 25_000;
  const maxRows = opts.maxRows ?? 50_000;

  // Caché por día. El carril `ambos` corre la detección dos veces (un proceso
  // para creación y otro para optimización) y en cada uno se descargan las
  // mismas 25.000 filas tres veces. Google no cobra por esto, pero son minutos
  // de reloj en la ventana del cron y la segunda pasada no aporta nada: el
  // informe de Search Console se cierra una vez al día.
  //
  // Se guarda con la consulta exacta en la clave (ventana, dimensiones, filtros
  // y límites): reutilizar el informe de otra consulta mezclaría mercados.
  // `EDITORIAL_GSC_CACHE` vacío desactiva la caché; `EDITORIAL_GSC_SIN_CACHE=1`
  // fuerza una descarga nueva sin borrar nada.
  const carpeta = (process.env.EDITORIAL_GSC_CACHE ?? '').trim();
  const clave = createHash('sha1')
    .update(
      JSON.stringify({
        siteUrl,
        desde: window.start,
        hasta: window.end,
        dimensions,
        pageContains: opts.pageContains ?? null,
        queryEquals: opts.queryEquals ?? null,
        rowLimit,
        maxRows,
      }),
    )
    .digest('hex')
    .slice(0, 16);
  const archivo = carpeta ? join(carpeta, `${clave}.json`) : '';
  if (archivo && process.env.EDITORIAL_GSC_SIN_CACHE !== '1' && existsSync(archivo)) {
    try {
      const guardado = JSON.parse(readFileSync(archivo, 'utf8')) as { at: number; resultado: GscFetchResult };
      // 12 h: cubre la mañana (dos carriles, reintentos) y no reutiliza el
      // informe de ayer.
      if (Date.now() - guardado.at < 12 * 60 * 60 * 1000) return guardado.resultado;
    } catch {
      /* caché corrupta: se ignora y se descarga */
    }
  }

  const rows: GscRow[] = [];
  let startRow = 0;
  let httpStatus: number | undefined;

  while (rows.length < maxRows) {
    const payload: Record<string, unknown> = {
      startDate: window.start,
      endDate: window.end,
      dimensions,
      rowLimit,
      startRow,
      dataState: 'final',
    };
    // Filtros de lectura. `pageContains` ya existia; `queryEquals` se anade
    // para preguntar «quien atiende esta consulta» sin traerse el mercado entero.
    const filtros: Array<Record<string, string>> = [];
    if (opts.pageContains) filtros.push({ dimension: 'page', operator: 'contains', expression: opts.pageContains });
    if (opts.queryEquals) filtros.push({ dimension: 'query', operator: 'equals', expression: opts.queryEquals });
    if (filtros.length > 0) payload.dimensionFilterGroups = [{ groupType: 'and', filters: filtros }];

    const res = await guardedFetch(`${API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    httpStatus = res.status;

    if (!res.ok) {
      const text = await res.text();
      return { ok: false, rows: [], error: text.slice(0, 400), httpStatus: res.status };
    }

    const json = (await res.json()) as { rows?: Array<Record<string, unknown>> };
    const batch = json.rows ?? [];
    if (batch.length === 0) break;

    for (const r of batch) {
      const keys = (r.keys as string[] | undefined) ?? [];
      rows.push({
        ...(dimensions.includes('page') ? { page: keys[dimensions.indexOf('page')] } : {}),
        ...(dimensions.includes('query') ? { query: keys[dimensions.indexOf('query')] } : {}),
        // Sin estas dos, el filtro por mercado se aplicaba sobre datos globales:
        // Panamá y Venezuela recibían las consultas de México.
        ...(dimensions.includes('country') ? { country: keys[dimensions.indexOf('country')]?.toUpperCase() } : {}),
        ...(dimensions.includes('device') ? { device: keys[dimensions.indexOf('device')] } : {}),
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
        ctr: Number(r.ctr ?? 0),
        position: Number(r.position ?? 0),
      });
    }

    if (batch.length < rowLimit) break;
    startRow += batch.length;
  }

  const resultado: GscFetchResult = { ok: true, rows, ...(httpStatus ? { httpStatus } : {}) };
  if (archivo) {
    try {
      mkdirSync(carpeta, { recursive: true });
      writeFileSync(archivo, JSON.stringify({ at: Date.now(), resultado }), 'utf8');
    } catch {
      /* la caché nunca tumba una consulta */
    }
  }
  return resultado;
}

/** Lista de propiedades visibles para la cuenta. Útil para diagnosticar accesos. */
export async function listSites(accessToken: string): Promise<string[]> {
  const res = await guardedFetch(`${API}/sites`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error(`No se pudieron listar propiedades (${res.status})`);
  const json = (await res.json()) as { siteEntry?: Array<{ siteUrl: string }> };
  return (json.siteEntry ?? []).map((s) => s.siteUrl);
}
