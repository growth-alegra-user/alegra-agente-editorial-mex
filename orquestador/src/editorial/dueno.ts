/**
 * ¿Quién atiende ya esta consulta?
 *
 * El ciclo decidía crear o intervenir por parecido de título y slug, sin
 * preguntar a Search Console. Consecuencia real: propuso crear un artículo para
 * «seniat rif» cuando /venezuela/como-renovar-o-actualizar-el-rif-en-seniat/
 * acumula 243.232 impresiones, y propuso intervenir
 * /panama/alternativas-al-facturador-gratuito (7 impresiones) cuando la dueña
 * de «facturador gratuito» es /panama/facturador-gratuito-dgi (4.839).
 *
 * Esto solo mide y decide. No escribe nada.
 */

export type DuenoDeConsulta = {
  url: string;
  impresiones: number;
  clics: number;
  posicion: number;
};

const rutaDe = (url: string): string => {
  const sinHost = url.replace(/^https?:\/\/[^/]+/i, '');
  return `/${sinHost.replace(/^\/+/, '').replace(/\/+$/, '')}`;
};

/**
 * Devuelve la URL del mercado que más impresiones recibe por esa consulta.
 *
 * null significa «nadie la atiende»: ahí crear es legítimo. Un mínimo de
 * impresiones evita que una URL que apareció una vez (3 impresiones) bloquee
 * una pieza nueva que sí hace falta.
 */
export function elegirDueno(
  filas: Array<Record<string, unknown>>,
  o: { basePath: string; host?: string; minimoImpresiones?: number },
): DuenoDeConsulta | null {
  const minimo = o.minimoImpresiones ?? 200;
  const prefijo = rutaDe(o.basePath || '/');
  // La propiedad de Search Console es sc-domain:alegra.com, asi que las filas
  // traen tambien www.alegra.com: esa pagina puede rankear sin ser canibal del
  // blog. Si el mercado dice su host, se exige.
  const host = o.host?.toLowerCase();

  let mejor: DuenoDeConsulta | null = null;
  for (const f of filas) {
    const page = String(f.page ?? '');
    if (!page) continue;
    // Solo el blog de ese mercado: www.alegra.com puede rankear y no es
    // canibalización del blog.
    if (host && page.replace(/^https?:\/\//i, '').split('/')[0]?.toLowerCase() !== host) continue;
    if (!rutaDe(page).startsWith(prefijo)) continue;

    const impresiones = Number(f.impressions ?? 0);
    if (!Number.isFinite(impresiones)) continue;
    if (!mejor || impresiones > mejor.impresiones) {
      mejor = {
        url: page,
        impresiones,
        clics: Number(f.clicks ?? 0),
        posicion: Number(f.position ?? 0),
      };
    }
  }

  if (!mejor || mejor.impresiones < minimo) return null;
  return mejor;
}

/** Frase corta para el aviso y el log. */
export function explicarDueno(d: DuenoDeConsulta): string {
  return `${d.url} acumula ${d.impresiones.toLocaleString('es-MX')} impresiones en 90 días (posición ${d.posicion.toFixed(1)})`;
}
