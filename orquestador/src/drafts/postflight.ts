/**
 * Postflight: después de escribir se vuelve a leer la entrada y se comprueba
 * que lo publicado es lo previsto y que sobrevivieron los activos protegidos.
 */

import { inventarioActivos, type Activo } from './preservacion.ts';
import { guardedFetch } from '../connectors/guard.ts';

export type ResultadoPostflight = {
  ok: boolean;
  codigo?: 'POSTFLIGHT_FAILED' | 'CONCURRENT_MODIFICATION';
  errores: string[];
  hashPublicado: string;
  activosPublicados: Activo[];
};

const texto = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function verificarPostflight(e: {
  antes: { html: string; slug: string; title: string };
  propuesta: { html: string; slug: string; title: string };
  publicado: { html: string; slug: string; title: string };
}): ResultadoPostflight {
  const errores: string[] = [];
  const activosPublicados = inventarioActivos(e.publicado.html);

  // 1. El slug no puede haber cambiado.
  if (e.publicado.slug !== e.antes.slug) {
    errores.push(`el slug cambió: ${e.antes.slug} → ${e.publicado.slug}`);
    return { ok: false, codigo: 'CONCURRENT_MODIFICATION', errores, hashPublicado: '', activosPublicados };
  }

  // 2. Lo publicado tiene que parecerse a lo propuesto, no a otra cosa.
  const normal = (s: string): string => texto(s).toLowerCase();
  if (normal(e.publicado.html).slice(0, 400) !== normal(e.propuesta.html).slice(0, 400)) {
    errores.push('lo publicado no coincide con la propuesta en su apertura: pudo haber otra escritura');
  }

  // 3. Los activos protegidos del BEFORE deben seguir ahí.
  const activosAntes = inventarioActivos(e.antes.html);
  const idsDespues = new Set(activosPublicados.map((a) => a.assetId));
  for (const a of activosAntes) {
    if (a.politica === 'PROTECTED' || a.politica === 'UNKNOWN_PROTECTED') {
      if (!idsDespues.has(a.assetId)) errores.push(`se perdió ${a.tipo.toLowerCase()}: ${a.muestra.slice(0, 50)}`);
    }
  }

  // 4. Título no vacío y sin placeholders.
  if (e.publicado.title.trim().length < 15) errores.push('título publicado demasiado corto o vacío');
  // El marcador «TODO» va sin la opción `i` y se busca en el texto visible: con
  // /TODO/i cualquier artículo en español que dijera «todo» fallaba el postflight
  // y la entrada se restauraba. Caso real: VE «rif de emprendedores», 24-11-2026.
  const textoVisible = e.publicado.html.replace(/<[^>]+>/g, ' ');
  const marcador =
    /lorem ipsum|placeholder/i.test(textoVisible) ||
    /\bTODO\b/.test(textoVisible) ||
    /\{\{[^}]*\}\}/.test(textoVisible);
  if (marcador) {
    errores.push('quedó un placeholder en el contenido');
  }

  return {
    ok: errores.length === 0,
    ...(errores.length > 0 ? { codigo: 'POSTFLIGHT_FAILED' as const } : {}),
    errores,
    hashPublicado: String(activosPublicados.length),
    activosPublicados,
  };
}

/**
 * Postflight de la PÁGINA, no de la API.
 *
 * `escribirConGarantias` ya vuelve a leer la entrada por la API y comprueba
 * slug, estado, longitud y activos. Eso responde «¿quedó guardado?», no
 * «¿qué ve el lector?». Entre una cosa y la otra hay WordPress, el tema, el
 * caché y Rank Math: un `noindex`, un canonical en otra URL, un título que no
 * es el que el aviso anuncia o un `<h1>` que el tema no imprime pasan el
 * postflight de la API sin que nadie se entere. Este lee la URL pública como
 * cualquier visitante y lo compara con lo que el agente creyó publicar.
 */
export type VerificacionPagina = {
  ok: boolean;
  url: string;
  estadoHttp: number;
  /** Fallos: la URL no muestra lo publicado. Se avisa. */
  errores: string[];
  /** Diferencias tolerables (Rank Math añade el nombre del sitio, etc.). */
  avisos: string[];
  visto: { titulo?: string; descripcion?: string; canonical?: string; robots?: string; h1?: string; palabras: number };
};

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', uuml: 'ü', ntilde: 'ñ',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ',
  iexcl: '¡', iquest: '¿', mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»',
};

/** HTML → texto comparable: sin etiquetas, sin entidades y sin acentos. */
export function textoComparable(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (_, n: string) => ENTIDADES[n.toLowerCase()] ?? ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Proporción de palabras «de contenido» de `a` que aparecen en `b`. */
function solape(a: string, b: string): number {
  const palabras = (s: string): Set<string> =>
    new Set(textoComparable(s).split(' ').filter((w) => w.length > 3 && !/^\d+$/.test(w)));
  const A = palabras(a);
  const B = palabras(b);
  if (A.size === 0) return 1;
  let comunes = 0;
  for (const w of A) if (B.has(w)) comunes += 1;
  return comunes / A.size;
}

const mismoDestino = (a: string, b: string): boolean => {
  const n = (u: string): string =>
    u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '').toLowerCase();
  return n(a) === n(b);
};

function leerCabecera(html: string): Omit<VerificacionPagina['visto'], 'palabras'> {
  const attr = (re: RegExp): string | undefined => re.exec(html)?.[1]?.trim();
  return {
    titulo: attr(/<title[^>]*>([\s\S]*?)<\/title>/i),
    descripcion:
      attr(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) ??
      attr(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i),
    canonical: attr(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']*)["']/i),
    robots:
      attr(/<meta[^>]+name=["']robots["'][^>]*content=["']([^"']*)["']/i) ??
      attr(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']robots["']/i),
    h1: attr(/<h1[^>]*>([\s\S]*?)<\/h1>/i),
  };
}

export async function verificarPaginaPublicada(e: {
  url: string;
  /**
   * Lo que el agente cree haber publicado. `titulo` es el título SEO (el que
   * Rank Math escribe en `<title>`) y `h1` el encabezado del artículo; no
   * siempre son el mismo texto y el tema puede reescribir el `<title>`.
   */
  esperado: { titulo: string; metaDescription?: string; h1?: string };
  /** La propagación de Rank Math y del caché tarda: se reintenta. */
  intentos?: number;
  esperaMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<VerificacionPagina> {
  const intentos = Math.max(1, e.intentos ?? 3);
  const espera = Math.max(0, e.esperaMs ?? 1500);
  let mejor: VerificacionPagina | null = null;

  for (let i = 1; i <= intentos; i += 1) {
    const r = await verificarUnaVez(e);
    if (mejor === null || r.errores.length < mejor.errores.length) mejor = r;
    if (r.ok) return r;
    if (i < intentos && espera > 0) await new Promise((res) => setTimeout(res, espera));
  }
  return mejor as VerificacionPagina;
}

async function verificarUnaVez(e: {
  url: string;
  esperado: { titulo: string; metaDescription?: string; h1?: string };
  fetchImpl?: typeof fetch;
}): Promise<VerificacionPagina> {
  const errores: string[] = [];
  const avisos: string[] = [];
  const vacio: VerificacionPagina = { ok: false, url: e.url, estadoHttp: 0, errores, avisos, visto: { palabras: 0 } };

  let html = '';
  let estadoHttp = 0;
  try {
    const pedir = (e.fetchImpl ?? (guardedFetch as unknown as typeof fetch));
    const r = await pedir(e.url, {
      headers: { 'user-agent': 'Alegra-EditorialAgent/1.0 (postflight)', accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
    });
    estadoHttp = r.status;
    if (!r.ok) {
      errores.push(`la URL respondió ${r.status}`);
      return { ...vacio, estadoHttp };
    }
    html = await r.text();
  } catch (err) {
    errores.push(`no se pudo leer la URL: ${(err as Error).message}`);
    return { ...vacio, estadoHttp };
  }

  const cab = leerCabecera(html);
  const cuerpo = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const visible = textoComparable(cuerpo);
  const visto = { ...cab, palabras: visible.split(' ').filter(Boolean).length };

  if (!cab.titulo) {
    errores.push('la página no tiene <title>');
  } else {
    const s = solape(e.esperado.titulo, cab.titulo);
    if (s < 0.2) errores.push(`el título de la página no es el publicado: «${cab.titulo.slice(0, 80)}»`);
    else if (s < 0.6) avisos.push(`el título de la página cambió algo: «${cab.titulo.slice(0, 80)}»`);
  }

  if (e.esperado.metaDescription && e.esperado.metaDescription.trim().length > 0) {
    if (!cab.descripcion) errores.push('la página no tiene meta descripción (el aviso la anuncia)');
    else if (solape(e.esperado.metaDescription, cab.descripcion) < 0.4) {
      avisos.push(`la meta descripción de la página no es la que se guardó: «${cab.descripcion.slice(0, 80)}»`);
    }
  }

  if (!cab.canonical) {
    avisos.push('la página no declara canonical');
  } else if (!mismoDestino(cab.canonical, e.url)) {
    errores.push(`el canonical apunta a otra URL: ${cab.canonical}`);
  }

  if (cab.robots && /noindex|none/i.test(cab.robots)) {
    errores.push(`la página está en noindex (robots: ${cab.robots})`);
  }

  if (!cab.h1) errores.push('la página no muestra ningún H1');
  else {
    const esperadoH1 = e.esperado.h1 ?? e.esperado.titulo;
    if (solape(esperadoH1, cab.h1) < 0.3) {
      avisos.push(`el H1 no coincide con el título publicado: «${textoComparable(cab.h1).slice(0, 80)}»`);
    }
  }

  if (/\blorem ipsum\b|\{\{/.test(visible)) errores.push('la página muestra un marcador pendiente');

  return { ok: errores.length === 0, url: e.url, estadoHttp, errores, avisos, visto };
}
