/**
 * Normalización de URL para agrupar métricas por página.
 *
 * Sin esto, `/x/` y `/x/#Seccion` cuentan como dos páginas distintas y la
 * atribución de Search Console se rompe.
 */

const PARAMETROS_RUIDO = /^(utm_|gclid$|fbclid$|msclkid$|mc_cid$|mc_eid$|_ga$|ref$|source$)/i;

export function normalizarUrl(entrada: string): string {
  const texto = (entrada ?? '').trim();
  if (texto.length === 0) return '';
  let u: URL;
  try {
    u = new URL(texto);
  } catch {
    return texto.split('#')[0] ?? texto;
  }

  u.hash = '';
  for (const clave of [...u.searchParams.keys()]) {
    if (PARAMETROS_RUIDO.test(clave)) u.searchParams.delete(clave);
  }

  const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  const ruta = u.pathname.replace(/\/+$/, '') || '/';
  const query = u.searchParams.toString();
  return `https://${host}${ruta}${query ? `?${query}` : ''}`;
}

/** ¿Dos URLs apuntan a la misma página canónica? */
export function mismaPagina(a: string, b: string): boolean {
  return normalizarUrl(a) === normalizarUrl(b);
}
