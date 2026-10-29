/**
 * Clasificación de una URL por mercado.
 *
 * Este módulo existe por un problema real detectado en datos de producción:
 * filtrar por `contains('/mexico/')` devuelve también
 *   www.alegra.com/mexico/... , academy.alegra.com/mexico/... y
 *   escuela-emprendedores.alegra.com/mexico/...
 * que NO son el blog. Sin filtro de host, el reporte mezcla productos con
 * contenido y los números dejan de significar lo mismo.
 */

import type { Market } from './types.ts';

export type UrlClass = {
  marketId: string | null;
  host: string;
  path: string;
  reason:
    | 'MATCH'
    | 'HOST_NO_ES_BLOG'
    | 'URL_INVALIDA'
    | 'SIN_MERCADO'
    | 'PREFIJO_AMBIGUO';
};

function normalizePath(p: string): string {
  if (p.length > 1 && p.endsWith('/')) return p.slice(0, -1);
  return p;
}

/**
 * URL canónica para agrupar variantes de la misma página.
 *
 * GSC devuelve a veces `http://` y `https://`, con y sin `www.`, o con
 * parámetros de campaña. Tratarlas como páginas distintas duplica alertas y
 * parte las métricas: la misma URL apareció dos veces en el backlog.
 * Se usa SOLO como clave; la URL original se conserva para el reporte.
 */
export function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.protocol = 'https:';
    u.hash = '';
    u.search = '';
    let host = u.hostname.toLowerCase();
    if (host.startsWith('www.')) host = host.slice(4);
    let path = u.pathname.replace(/\/+$/, '');
    if (path === '') path = '/';
    return `${u.protocol}//${host}${path}`;
  } catch {
    return raw;
  }
}

export function classifyUrl(rawUrl: string, markets: Market[]): UrlClass {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { marketId: null, host: '', path: rawUrl, reason: 'URL_INVALIDA' };
  }

  const host = parsed.hostname.toLowerCase();
  const path = normalizePath(parsed.pathname.toLowerCase());

  const blogHosts = new Set(markets.map((m) => m.host.toLowerCase()));
  if (!blogHosts.has(host)) {
    return { marketId: null, host, path, reason: 'HOST_NO_ES_BLOG' };
  }

  // Gana el prefijo más largo: /costa-rica no debe caer en un mercado con "/"
  const candidates = markets
    .filter((m) => m.host.toLowerCase() === host)
    .map((m) => ({ market: m, base: normalizePath(m.basePath.toLowerCase()) }))
    .filter(({ base }) => base === '' || path === base || path.startsWith(`${base}/`))
    .sort((a, b) => b.base.length - a.base.length);

  const winner = candidates[0];
  if (!winner) return { marketId: null, host, path, reason: 'SIN_MERCADO' };

  // Si otro mercado comparte host con un prefijo igual de específico, es ambiguo.
  const tied = candidates.filter((c) => c.base.length === winner.base.length);
  if (tied.length > 1) return { marketId: null, host, path, reason: 'PREFIJO_AMBIGUO' };

  return { marketId: winner.market.id, host, path, reason: 'MATCH' };
}
