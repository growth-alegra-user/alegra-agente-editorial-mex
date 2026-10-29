/**
 * Conector WordPress — inventario editorial en SOLO LECTURA.
 *
 * Nunca escribe: el guardia sólo permite GET sobre `/wp-json/wp/v2/posts`,
 * y este módulo no tiene ninguna función de creación, edición ni borrado.
 *
 * Credenciales por mercado: `WP_<SITEKEY>_BASE_URL`, `WP_<SITEKEY>_USER`,
 * `WP_<SITEKEY>_APP_PASSWORD`. Se usa Application Password, no la clave de la
 * cuenta. Si falta cualquiera de las tres, el mercado se declara sin inventario
 * en lugar de asumirlo vacío.
 */

import { guardedFetch } from './guard.ts';
import type { Market } from '../core/types.ts';

export type WpArticle = {
  id: number;
  /** Tipo de contenido de WordPress: posts, glosario, descargables… */
  type: string;
  url: string;
  slug: string;
  status: string;
  /** Fecha de publicación original (primera publicación, no la de edición). */
  date: string;
  modified: string;
};

export type WpInventory = {
  ok: boolean;
  articles: WpArticle[];
  total: number;
  byType: Record<string, number>;
  /** Cómo se pudo leer: con credencial o por lectura pública. */
  authMode: 'authenticated' | 'public' | 'mixed';
  error?: string;
  httpStatus?: number;
};

export type WpConfig = { baseUrl: string; user: string; password: string; siteKey: string };

/**
 * Resuelve la configuración de WordPress de un mercado.
 *
 * Descubrimiento: los subsitios comparten usuario y Application Password
 * (validado contra los cinco mercados con HTTP 200), así que basta un par
 * `WP_USER` / `WP_APP_PASSWORD` para todos. La URL base se deriva del propio
 * mercado (`host` + `basePath`), que ya está en la configuración.
 *
 * Las variables por mercado (`WP_MX_USER`, …) siguen existiendo como override
 * si algún día un mercado necesita credenciales distintas.
 */
export function wpConfigFor(
  market: Pick<Market, 'wpSiteKey' | 'host' | 'basePath'>,
  env: NodeJS.ProcessEnv = process.env,
): WpConfig | null {
  const key = market.wpSiteKey;
  if (!key) return null;

  const baseUrl = (env[`WP_${key}_BASE_URL`] ?? `https://${market.host}${market.basePath}`).replace(/\/+$/, '');
  const user = env[`WP_${key}_USER`] ?? env.WP_USER;
  const password = env[`WP_${key}_APP_PASSWORD`] ?? env.WP_APP_PASSWORD;
  if (!baseUrl || !user || !password) return null;
  return { baseUrl, user, password, siteKey: key };
}

function authHeader(cfg: WpConfig): string {
  return `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`;
}

const FIELDS = 'id,date,modified,link,slug,status';

/**
 * Lee varios tipos de contenido.
 *
 * No alcanza con `posts`: en el blog IE Venezuela sólo 29 de las 183 URLs son
 * posts; las otras 152 son entradas de `glosario`. Leer un solo tipo dejaba el
 * detector de «sin tracción» ciego en ese mercado.
 */
export async function fetchInventory(
  cfg: WpConfig,
  opts: { perPage?: number; maxPages?: number; types?: string[] } = {},
): Promise<WpInventory> {
  const perPage = Math.min(Math.max(opts.perPage ?? 100, 1), 100);
  const maxPages = opts.maxPages ?? 60;
  const types = opts.types && opts.types.length > 0 ? opts.types : ['posts'];

  const articles: WpArticle[] = [];
  const byType: Record<string, number> = {};
  let total = 0;
  let authenticated = 0;
  let publicReads = 0;

  for (const type of types) {
    let typeTotal = 0;

    for (let page = 1; page <= maxPages; page += 1) {
      const url = `${cfg.baseUrl}/wp-json/wp/v2/${type}?status=publish&per_page=${perPage}&page=${page}&orderby=date&order=desc&_fields=${FIELDS}`;
      const baseHeaders: Record<string, string> = {
        // Cloudflare devuelve 1010 si el User-Agent es de un cliente desconocido.
        'User-Agent': 'curl/8.7.1',
        Accept: 'application/json',
      };

      let res = await guardedFetch(url, {
        method: 'GET',
        headers: { ...baseHeaders, Authorization: authHeader(cfg) },
      });
      let mode: 'authenticated' | 'public' = 'authenticated';

      // 401/403 = el usuario no tiene rol en ESTE subsitio (pasa en Venezuela).
      // El contenido publicado es público: se reintenta sin credencial y se
      // declara la lectura pública en lugar de dejar el mercado sin inventario.
      if (res.status === 401 || res.status === 403) {
        res = await guardedFetch(url, { method: 'GET', headers: baseHeaders });
        mode = 'public';
      }

      if (!res.ok) {
        // WordPress responde 400 con rest_post_invalid_page_number al pasarse.
        if (page > 1 && res.status === 400) break;
        const text = await res.text();
        // Un tipo que no existe (404) no invalida el resto del inventario.
        if (res.status === 404) break;
        return {
          ok: false,
          articles,
          total,
          byType,
          authMode: publicReads > 0 && authenticated > 0 ? 'mixed' : publicReads > 0 ? 'public' : 'authenticated',
          error: `HTTP ${res.status} en ${type}: ${text.slice(0, 300)}`,
          httpStatus: res.status,
        };
      }

      if (mode === 'public') publicReads += 1;
      else authenticated += 1;

      if (page === 1) {
        const headerTotal = Number(res.headers.get('x-wp-total') ?? 0);
        if (Number.isFinite(headerTotal)) typeTotal = headerTotal;
      }

      const batch = (await res.json()) as Array<{
        id?: number;
        date?: string;
        modified?: string;
        link?: string;
        slug?: string;
        status?: string;
      }>;

      if (!Array.isArray(batch) || batch.length === 0) break;

      for (const item of batch) {
        if (typeof item.id !== 'number' || typeof item.link !== 'string') continue;
        articles.push({
          id: item.id,
          type,
          url: item.link,
          slug: item.slug ?? '',
          status: item.status ?? 'publish',
          date: item.date ?? '',
          modified: item.modified ?? '',
        });
      }

      if (batch.length < perPage) break;
    }

    byType[type] = typeTotal;
    total += typeTotal;
  }

  return {
    ok: true,
    articles,
    total: total || articles.length,
    byType,
    authMode: publicReads > 0 && authenticated > 0 ? 'mixed' : publicReads > 0 ? 'public' : 'authenticated',
  };
}
