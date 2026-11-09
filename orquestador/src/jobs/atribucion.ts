/**
 * Atribución página + consulta, intención y canibalización.
 *
 * Todo determinista: no hay modelo en este archivo. Solo se cruzan datos de
 * Search Console con el inventario del mercado.
 */

import { normalizarUrl } from '../core/urls.ts';
import type { ConsultaPagina, Intencion, PerfilUrl } from './seleccion.ts';
import { clasificarTipoContenido } from './tipoContenido.ts';

export type FilaGsc = {
  page: string;
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

const SENALES: Record<Exclude<Intencion, 'ambigua' | 'mixta'>, RegExp> = {
  // «tribut|cfdi|islr|seniat|rif» no estaban y dejaban en «ambigua» consultas
  // fiscales evidentes: «unidad tributaria 2026» no coincidía con ninguna regla.
  empresarial: /(empresa|empresario|negocio|factur|impuesto|declaraci|flujo de caja|pyme|emprendedor|tribut|cfdi|islr|seniat|rif|fiscal|r[eé]gimen|itbms|diot|constancia|comprobante|sat)/,
  'tecnico-contable': /(asiento|partida doble|conciliaci|norma de informaci|niif|auditor[ií]a contable|contador p[uú]blico)/,
  'laboral-personal': /(vacaciones|n[oó]mina|liquidaci[oó]n|horas extra|prestaciones|aguinaldo|finiquito)/,
  normativa: /(ley|decreto|resoluci[oó]n|c[oó]digo fiscal|reglamento|reforma)/,
};

/** Intención a partir de la consulta y el slug. Ambigua si hay señales cruzadas. */
export function clasificarIntencion(texto: string): Intencion {
  const t = texto.toLowerCase();
  const activas = Object.entries(SENALES)
    .filter(([, re]) => re.test(t))
    .map(([k]) => k as Intencion);
  if (activas.length === 0) return 'ambigua';
  if (activas.length > 1) return 'mixta';
  return activas[0] as Intencion;
}

/** Conexión razonable con un producto de Alegra, sin adivinar de más. */
export function tieneConexionProducto(texto: string): boolean {
  return /(factur|contabilidad|n[oó]mina|inventario|pos|alegra|impuesto|declaraci)/i.test(texto);
}

export type EntradaAtribucion = {
  actual: FilaGsc[];
  previa: FilaGsc[];
  marketId: string;
  basePath: string;
  host: string;
  /** Días que cubren las filas (90 por política de medición). */
  dias?: number;
  /** Entradas del inventario: url + fecha de modificación y de publicación. */
  inventario: Array<{ url: string; modified?: string; type?: string; date?: string }>;
};

/** Agrupa page+query en perfiles por página canónica del mercado. */
export function construirPerfiles(e: EntradaAtribucion): PerfilUrl[] {
  const prefijo = e.basePath.endsWith('/') ? e.basePath : `${e.basePath}/`;
  const previa = new Map(e.previa.map((f) => [`${normalizarUrl(f.page)}|${f.query}`, f]));
  const porPagina = new Map<string, ConsultaPagina[]>();

  for (const f of e.actual) {
    const url = normalizarUrl(f.page);
    if (!url.startsWith(`https://${e.host}${prefijo}`)) continue;
    if (f.impressions <= 0) continue;
    const antes = previa.get(`${url}|${f.query}`);
    const fila: ConsultaPagina = {
      query: f.query,
      clicks: f.clicks,
      impressions: f.impressions,
      ctr: f.ctr,
      position: f.position,
      ...(antes ? { prevClicks: antes.clicks, prevImpressions: antes.impressions, prevPosition: antes.position } : {}),
    };
    porPagina.set(url, [...(porPagina.get(url) ?? []), fila]);
  }

  const inventario = new Map(e.inventario.map((i) => [normalizarUrl(i.url), i]));

  return [...porPagina.entries()].map(([url, consultas]) => {
    const entrada = inventario.get(url);
    const texto = `${consultas[0]?.query ?? ''} ${url.replace(/^https?:\/\/[^/]+\//, '')}`;
    return {
      url,
      tipo: clasificarTipoContenido({
        url,
        ...(entrada?.type ? { wpType: entrada.type } : {}),
        basePath: e.basePath,
      }),
      market: e.marketId,
      programa: 'IE' as const,
      intencion: clasificarIntencion(texto),
      consultas,
      diasVentana: e.dias ?? 90,
      productoAlegra: tieneConexionProducto(texto),
      ...(entrada?.modified ? { modified: entrada.modified } : {}),
      ...(entrada?.date ? { publicado: entrada.date } : {}),
    };
  });
}

/**
 * Canibalización determinista: dos o más páginas propias se reparten los clics
 * de la misma consulta. No se resuelve aquí: se marca para auditoría.
 */
export function marcarCanibalizacion(perfiles: PerfilUrl[]): PerfilUrl[] {
  const porConsulta = new Map<string, Array<{ perfil: PerfilUrl; c: ConsultaPagina }>>();
  for (const p of perfiles) {
    for (const c of p.consultas) {
      // Solo compiten de verdad las páginas que aparecen en el top 20 y se
      // llevan clics: compartir una consulta en la cola no es canibalizar.
      if (c.position > 20 || c.clicks < 5) continue;
      porConsulta.set(c.query, [...(porConsulta.get(c.query) ?? []), { perfil: p, c }]);
    }
  }
  const marcadas = new Map<string, PerfilUrl>();
  for (const [, lista] of porConsulta) {
    const unicas = [...new Map(lista.map((x) => [x.perfil.url, x])).values()];
    if (unicas.length < 2) continue;
    const clicsTotales = unicas.reduce((a, x) => a + x.c.clicks, 0);
    const reparten = unicas.filter((x) => x.c.clicks / Math.max(clicsTotales, 1) >= 0.1);
    if (reparten.length < 2) continue;
    for (const x of reparten) marcadas.set(x.perfil.url, { ...x.perfil, canibalizacion: 'PENDIENTE' });
  }
  return perfiles.map((p) => marcadas.get(p.url) ?? p);
}
