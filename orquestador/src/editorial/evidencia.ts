/**
 * Etapa 1 — recolección de evidencia.
 *
 * Junta lo que el sistema ya sabe de una URL sin gastar en datos de pago:
 * Search Console (90 días y los 90 anteriores), el inventario del blog y el
 * contenido vivo. DataForSEO no aparece aquí y no debe aparecer nunca.
 */

import type { WpConfig } from '../connectors/wordpress.ts';
import { querySearchAnalytics } from '../connectors/gsc.ts';
import { construirPerfiles, marcarCanibalizacion, type FilaGsc } from '../jobs/atribucion.ts';
import type { PerfilUrl } from '../jobs/seleccion.ts';
import { normalizarUrl } from '../core/urls.ts';
import type { ContenidoVivo, EvidenciaEtapa1 } from './estrategia.ts';

export type OpcionesEvidencia = {
  /** Token de Search Console ya obtenido por el llamador. */
  token: string;
  gscProperty: string;
  marketId: string;
  host: string;
  basePath: string;
  /** Ventana actual y anterior. */
  ventana: { start: string; end: string; days: number };
  ventanaPrevia: { start: string; end: string; days: number };
  inventario: Array<{ url: string; slug?: string; modified?: string; type?: string }>;
  /** Slug o URL de la página a analizar. */
  objetivo: string;
};

/** Métricas del HTML: lo que se puede contar sin modelo. */
export function medirContenido(html: string): ContenidoVivo {
  const texto = html.replace(/<[^>]+>/g, ' ');
  return {
    palabras: texto.split(/\s+/).filter(Boolean).length,
    h2: (html.match(/<h2\b/gi) ?? []).length,
    h3: (html.match(/<h3\b/gi) ?? []).length,
    tablas: (html.match(/<table\b/gi) ?? []).length,
    // Internos: dominio propio y rutas relativas (/mexico/...).
    enlacesInternos: (html.match(/href="(?:https?:\/\/blog\.alegra\.com|\/(?!\/))/gi) ?? []).length,
    enlacesExternos: (html.match(/href="https?:\/\/(?!blog\.alegra\.com)/gi) ?? []).length,
    elementosLista: (html.match(/<li\b/gi) ?? []).length,
  };
}

const filasDe = (rows: Array<Record<string, unknown>>): FilaGsc[] =>
  rows.map((f) => {
    const r = f as { page?: string; query?: string; keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number };
    return {
      page: String(r.page ?? r.keys?.[0] ?? ''),
      query: String(r.query ?? r.keys?.[1] ?? ''),
      clicks: Number(r.clicks ?? 0),
      impressions: Number(r.impressions ?? 0),
      ctr: Number(r.ctr ?? 0),
      position: Number(r.position ?? 0),
    };
  });

export async function leerEvidencia(o: OpcionesEvidencia): Promise<EvidenciaEtapa1> {
  const prefijo = o.basePath.endsWith('/') ? o.basePath : `${o.basePath}/`;

  // Consulta dirigida al slug: pedir todo el mercado en page×query llena el
  // límite de filas y una URL pequeña (162 impresiones) queda fuera del corte.
  const filtro = o.objetivo.includes('://')
    ? new URL(o.objetivo).pathname.replace(/\/+$/, '')
    : `${prefijo}${o.objetivo.replace(/^\/+/, '')}`.replace(/\/+$/, '');

  const [actual, previa] = await Promise.all([
    querySearchAnalytics({
      accessToken: o.token,
      siteUrl: o.gscProperty,
      window: o.ventana,
      dimensions: ['page', 'query'],
      pageContains: filtro,
      rowLimit: 2_000,
      maxRows: 5_000,
    }),
    querySearchAnalytics({
      accessToken: o.token,
      siteUrl: o.gscProperty,
      window: o.ventanaPrevia,
      dimensions: ['page', 'query'],
      pageContains: filtro,
      rowLimit: 2_000,
      maxRows: 5_000,
    }),
  ]);

  // Canibalizacion: hace falta la flota del mercado, no solo esta URL. Sin esta
  // consulta el aviso salia siempre en «sin riesgo», que es peor que no avisar.
  const flota = await querySearchAnalytics({
    accessToken: o.token,
    siteUrl: o.gscProperty,
    window: o.ventana,
    dimensions: ['page', 'query'],
    pageContains: prefijo,
    rowLimit: 25_000,
    maxRows: 25_000,
  });

  const perfiles = marcarCanibalizacion(
    construirPerfiles({
      actual: filasDe((actual.rows ?? []) as Array<Record<string, unknown>>),
      previa: filasDe((previa.rows ?? []) as Array<Record<string, unknown>>),
      marketId: o.marketId,
      basePath: o.basePath,
      host: o.host,
      inventario: o.inventario,
    }),
  );

  const perfilesFlota = construirPerfiles({
    actual: filasDe((flota.rows ?? []) as Array<Record<string, unknown>>),
    previa: [],
    marketId: o.marketId,
    basePath: o.basePath,
    host: o.host,
    inventario: o.inventario,
  });

  // Se compara por ruta, no por URL completa: el perfil puede venir con host y
  // el objetivo como slug suelto, y comparando cadenas nunca coincidían.
  const rutaDe = (u: string): string => {
    const sinHost = u.replace(/^https?:\/\/[^/]+/i, '');
    return `/${sinHost.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  };
  const objetivo = o.objetivo.includes('://')
    ? rutaDe(o.objetivo)
    : rutaDe(`${o.basePath}/${o.objetivo.replace(/^\/+/, '')}`);
  const perfil = perfiles.find((p) => rutaDe(p.url) === objetivo) ?? null;

  return {
    market: o.marketId,
    url: perfil?.url ?? objetivo,
    consultas: (perfil?.consultas ?? []).map((c) => ({
      query: c.query,
      clics: c.clicks,
      impresiones: c.impressions,
      ctr: c.ctr,
      posicion: c.position,
    })),
    consultasPrevias: (perfil?.consultas ?? [])
      .filter((c) => (c.prevImpressions ?? 0) > 0)
      .map((c) => ({
        query: c.query,
        clics: c.prevClicks ?? 0,
        impresiones: c.prevImpressions ?? 0,
        ctr: c.prevImpressions ? (c.prevClicks ?? 0) / (c.prevImpressions ?? 1) : 0,
        posicion: c.prevPosition ?? 0,
      })),
    contenido: null,
    canibalizacion: canibalizacionDe(perfilesFlota, perfil),
    diasPublicada: null,
  };
}

/**
 * Consultas de esta URL que otra página del mercado atiende mejor: esas no se
 * reclaman. Se mide con el perfil ajeno, no con una corazonada.
 */
function canibalizacionDe(
  perfiles: PerfilUrl[],
  perfil: PerfilUrl | null,
): EvidenciaEtapa1['canibalizacion'] {
  if (!perfil) return [];
  const mias = new Set(perfil.consultas.map((c) => c.query.toLowerCase()));
  const fuera: EvidenciaEtapa1['canibalizacion'] = [];
  for (const otro of perfiles) {
    if (otro.url === perfil.url) continue;
    for (const c of otro.consultas) {
      if (!mias.has(c.query.toLowerCase())) continue;
      // Solo compite quien está en el top 20 y se lleva clics.
      if (c.position > 20 || c.clicks < 5) continue;
      fuera.push({ query: c.query, dueno: otro.url, posicionDueno: c.position });
    }
  }
  return fuera.slice(0, 20);
}

/** Rellena la parte del HTML: la llama el script porque necesita WordPress. */
export async function medirUrlViva(
  cfg: WpConfig,
  ev: EvidenciaEtapa1,
  leer: (cfg: WpConfig, slug: string, types?: string[]) => Promise<{ content?: string; modified?: string } | null>,
): Promise<EvidenciaEtapa1> {
  // El perfil puede venir como ruta (/mexico/slug) o como URL completa.
  const ruta = ev.url.replace(/^https?:\/\/[^/]+/i, '');
  const slug = ruta.split('/').filter(Boolean).pop() ?? '';
  const vivo = await leer(cfg, slug);
  const contenido = vivo?.content ? medirContenido(vivo.content) : null;
  // `modified` de WordPress viene sin zona: con el servidor en otra hora la resta
  // da negativa («lleva -1 días desde el último cambio») y la página queda como si
  // se hubiera editado en el futuro. Se acota a 0: recién editada.
  const dias = vivo?.modified
    ? Math.max(0, Math.round((Date.now() - new Date(vivo.modified).getTime()) / 86_400_000))
    : null;
  return { ...ev, contenido, diasPublicada: dias };
}

/**
 * Evidencia para la etapa 1 usando las filas que el ciclo ya tiene en memoria.
 *
 * Sin llamadas nuevas a Search Console: el ciclo ya descargo page+query del
 * mercado. Esto permite decidir «esta URL no merece el gasto» antes de pedirle
 * nada al modelo.
 */
export function evidenciaDesdeFilas(o: {
  market: string;
  url: string;
  filasActuales: Array<Record<string, unknown>>;
  filasPrevias: Array<Record<string, unknown>>;
  html?: string;
  /** Días desde la publicación: sin esto no se puede saber si el CTR ya significa algo. */
  diasPublicada?: number | null;
}): EvidenciaEtapa1 {
  const ruta = (u: string): string => {
    const sinHost = u.replace(/^https?:\/\/[^/]+/i, '');
    return `/${sinHost.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  };
  const objetivo = ruta(o.url);

  const deLaUrl = (filas: Array<Record<string, unknown>>) => filasDe(filas).filter((f) => ruta(f.page) === objetivo);

  const actuales = deLaUrl(o.filasActuales);
  const previas = deLaUrl(o.filasPrevias);
  const previaPorConsulta = new Map(previas.map((f) => [f.query.toLowerCase(), f]));

  return {
    market: o.market,
    url: objetivo,
    consultas: actuales.map((f) => ({
      query: f.query,
      clics: f.clicks,
      impresiones: f.impressions,
      ctr: f.ctr,
      posicion: f.position,
    })),
    consultasPrevias: actuales
      .map((f) => previaPorConsulta.get(f.query.toLowerCase()))
      .filter((f): f is FilaGsc => Boolean(f))
      .map((f) => ({ query: f.query, clics: f.clicks, impresiones: f.impressions, ctr: f.ctr, posicion: f.position })),
    contenido: o.html ? medirContenido(o.html) : null,
    canibalizacion: [],
    diasPublicada: o.diasPublicada ?? null,
  };
}
