/**
 * Restauración de una URL que Google sigue mostrando y ya no existe.
 *
 * Caso real (Venezuela, 6-nov): `como-renovar-o-actualizar-el-rif-en-seniat`
 * acumuló 1.112.879 impresiones en 90 días, cayó en septiembre y hoy devuelve
 * 404. La página tiene historial: la acción correcta NO es escribir otra pieza
 * con un slug nuevo, es publicar en esa misma URL. Cambiar el slug tiraría a la
 * basura todo lo que Google ya sabe de ella.
 *
 * Este módulo solo decide; escribir es del ciclo.
 */

export type FilaUrlsRojas = {
  url: string;
  estado: string;
  http?: number;
  impresiones: number;
  clics: number;
  consulta?: string;
  destino?: string;
};

export type EstadoUrlsRojas = {
  market?: string;
  revisado?: string;
  filas?: FilaUrlsRojas[];
};

export type Restauracion = {
  url: string;
  slug: string;
  consulta: string;
  impresiones: number;
  clics: number;
  http?: number;
  /** Cuándo se comprobó que estaba rota. Un dato viejo no sirve para publicar. */
  revisado: string;
};

const sinEsquema = (u: string): string =>
  u
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase();

/** Clave de agrupación: sin esquema, sin barra final y sin ancla. */
export const claveDeUrl = (u: string): string => sinEsquema(u.split('#')[0] ?? u);

/** El slug es el último segmento de la ruta. Es lo único que no puede cambiar. */
export function slugDeUrl(url: string): string {
  const ruta = (url.split('#')[0] ?? url).replace(/^https?:\/\/[^/]+/i, '');
  const segmentos = ruta.split('/').filter(Boolean);
  return segmentos.length > 0 ? (segmentos[segmentos.length - 1] ?? '') : '';
}

/**
 * Elige qué restaurar. Devuelve null —y no restaura nada— si la comprobación
 * tiene más de `maxDias` (publicar sobre un dato viejo puede duplicar una página
 * que ya se arregló) o si la página rota no llega al mínimo de impresiones (una
 * URL sin historial no se «restaura»: se crea como cualquier otra).
 */
export function elegirRestauracion(
  datos: EstadoUrlsRojas | null | undefined,
  opts: { minImpresiones?: number; maxDias?: number; hoy?: Date } = {},
): Restauracion | null {
  const filas = datos?.filas ?? [];
  if (filas.length === 0) return null;

  const minImpresiones = opts.minImpresiones ?? Number(process.env.EDITORIAL_RESTAURACION_MIN_IMP ?? 500);
  const maxDias = opts.maxDias ?? Number(process.env.EDITORIAL_RESTAURACION_DIAS ?? 14);
  const hoy = opts.hoy ?? new Date();

  const revisado = datos?.revisado ? new Date(datos.revisado) : null;
  if (!revisado || Number.isNaN(revisado.getTime())) return null;
  const dias = (hoy.getTime() - revisado.getTime()) / 86_400_000;
  if (dias > maxDias) return null;

  const rotas = filas
    .filter((f) => f.estado === 'rota' && f.impresiones >= minImpresiones)
    .sort((a, b) => b.impresiones - a.impresiones);

  for (const f of rotas) {
    const slug = slugDeUrl(f.url);
    if (!slug) continue;
    const consulta = (f.consulta ?? '').trim() || slug.replace(/-/g, ' ');
    return {
      url: f.url.split('#')[0] ?? f.url,
      slug,
      consulta,
      impresiones: f.impresiones,
      clics: f.clics,
      ...(typeof f.http === 'number' ? { http: f.http } : {}),
      revisado: revisado.toISOString(),
    };
  }
  return null;
}

/** Texto para el log y el aviso: por qué se restaura y qué se recupera. */
export function explicarRestauracion(r: Restauracion): string {
  return [
    `la URL ${r.url} responde ${r.http ?? 404} y acumulaba ${Math.round(r.impresiones).toLocaleString('es-MX')} impresiones en 90 días: se restaura en la misma URL`,
    `slug intacto: «${r.slug}»`,
    `consulta objetivo: «${r.consulta}»`,
  ].join('\n');
}
