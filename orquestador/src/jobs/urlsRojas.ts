/**
 * URLs rojas: páginas que Google sigue mostrando y que ya no existen.
 *
 * El caso que lo motivó: `blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat`
 * acumuló 1.040.103 impresiones y 6.528 clics en 90 días y hoy responde 404. Cayó
 * en septiembre y nada lo dijo: Search Console recuerda la página, el Pareto la
 * marca «libre» y el ciclo intenta intervenirla sin encontrarla.
 *
 * Aquí solo se clasifica lo que devuelve la red. Las decisiones de contenido no
 * viven en este módulo.
 */

export type EstadoUrl = 'ok' | 'redirigida' | 'rota' | 'indeterminada';

export type ChequeoUrl = {
  url: string;
  impresiones: number;
  clics: number;
  estado: EstadoUrl;
  http?: number;
  destino?: string;
  /** Consulta que más impresiones trae a la página; es el tema si hay que restaurarla. */
  consulta?: string;
};

/** Clave de agrupación: sin esquema, sin barra final y sin ancla. */
export const claveDeUrl = (u: string): string => sinEsquema(u.split('#')[0] ?? u);

const sinEsquema = (u: string): string =>
  u
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase();

/**
 * 404 y 410 son «rota». Un 3xx que aterriza en la misma URL es sano; en otra es
 * «redirigida». 403, 429, 5xx y los timeouts NO son rota: son «no se pudo
 * comprobar», y confundirlos llenaría el aviso de falsos positivos (el SENIAT
 * responde 403 a todo lo que venga de fuera).
 */
export function clasificar(http: number, url: string, destino?: string): EstadoUrl {
  if (http >= 200 && http < 300) return 'ok';
  if (http === 404 || http === 410) return 'rota';
  if (http >= 300 && http < 400) {
    if (!destino) return 'indeterminada';
    return sinEsquema(destino) === sinEsquema(url) ? 'ok' : 'redirigida';
  }
  return 'indeterminada';
}

export const esRota = (c: ChequeoUrl): boolean => c.estado === 'rota';
export const esRedirigida = (c: ChequeoUrl): boolean => c.estado === 'redirigida';

/**
 * GSC devuelve page×query: varias filas por URL, y además las anclas de una misma
 * página cuentan como URLs distintas. En Venezuela, la página rota del RIF
 * aparecía siete veces (seis de ellas `#preguntas-frecuentes`…), así que se
 * agrupa sin el fragmento.
 */
export function agruparPorUrl(
  filas: Array<{ url: string; impresiones: number; clics: number }>,
): Array<{ url: string; impresiones: number; clics: number }> {
  const mapa = new Map<string, { url: string; impresiones: number; clics: number }>();
  for (const f of filas) {
    if (!f.url) continue;
    const base = f.url.split('#')[0] ?? f.url;
    const clave = claveDeUrl(base);
    const previo = mapa.get(clave);
    if (previo) {
      previo.impresiones += f.impresiones;
      previo.clics += f.clics;
    } else {
      mapa.set(clave, { url: base, impresiones: f.impresiones, clics: f.clics });
    }
  }
  return [...mapa.values()].sort((a, b) => b.impresiones - a.impresiones);
}

export type ResumenUrls = {
  revisadas: number;
  sanas: number;
  redirigidas: number;
  rotas: number;
  indeterminadas: number;
  /** Impresiones de las que pierde la página rota, por orden de magnitud. */
  impresionesEnRiesgo: number;
};

export function resumen(filas: ChequeoUrl[]): ResumenUrls {
  const r: ResumenUrls = {
    revisadas: filas.length,
    sanas: 0,
    redirigidas: 0,
    rotas: 0,
    indeterminadas: 0,
    impresionesEnRiesgo: 0,
  };
  for (const f of filas) {
    if (f.estado === 'ok') r.sanas += 1;
    else if (f.estado === 'redirigida') r.redirigidas += 1;
    else if (f.estado === 'rota') {
      r.rotas += 1;
      r.impresionesEnRiesgo += f.impresiones;
    } else r.indeterminadas += 1;
  }
  return r;
}

/** Lo que hay que arreglar hoy, de mayor a menor daño. */
export function aReparar(filas: ChequeoUrl[]): ChequeoUrl[] {
  return filas
    .filter((f) => f.estado === 'rota' || f.estado === 'redirigida')
    .sort((a, b) => (esRota(b) ? b.impresiones : 0) - (esRota(a) ? a.impresiones : 0));
}

export function tablaMarkdown(filas: ChequeoUrl[], top = 12): string {
  const orden = [...filas].sort((a, b) => b.impresiones - a.impresiones).slice(0, top);
  const lineas = [
    '| URL | Impresiones | Clics | Estado | HTTP |',
    '|---|---|---|---|---|',
    ...orden.map(
      (f) =>
        `| ${f.url.replace(/^https?:\/\/blog\.alegra\.com/, '')} | ${Math.round(f.impresiones).toLocaleString('es-MX')} | ${Math.round(f.clics).toLocaleString('es-MX')} | ${f.estado}${f.destino ? ` → ${f.destino}` : ''} | ${f.http ?? '—'} |`,
    ),
  ];
  return lineas.join('\n');
}
