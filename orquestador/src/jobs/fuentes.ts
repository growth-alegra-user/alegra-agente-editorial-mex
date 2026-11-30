/**
 * Lectura de una fuente oficial: qué se puede comprobar de ella y qué no.
 *
 * Un 200 solo prueba que el enlace abre. Para aprobar una afirmación hay que leer
 * el contenido. Y hay que distinguir tres cosas que se confunden con facilidad:
 *
 *  - `no_existe`: el servidor respondió 404/410, la URL no corresponde a nada.
 *  - `sin_acceso`: hay fuente, pero el servidor no la entrega (403, 5xx, tiempo
 *    agotado). El portal de la Asamblea Nacional de Venezuela es el caso vivo.
 *  - `pdf`: hay fuente y abre, pero este lector no extrae texto de un PDF. No es
 *    un fallo del enlace ni una ausencia de fuente: es una limitación nuestra, y
 *    la afirmación queda pendiente de revisión humana.
 *
 * La descarga pasa por `guardedFetch`: antes usaba `fetch` crudo y con eso se
 * podía leer cualquier URL (incluido `wp-json` de Siempre al Día) saltándose el
 * bloqueo de lectura del programa REFERENCE_ONLY.
 */

import { guardedFetch } from '../connectors/guard.ts';

export type EstadoFuente = 'texto' | 'pdf' | 'sin_acceso' | 'no_existe';

export type FuenteLeida = {
  url: string;
  estado: EstadoFuente;
  http?: number;
  /** Texto plano de la fuente, solo cuando `estado` es `texto`. */
  texto?: string;
  motivo?: string;
};

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const entidades: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&aacute;': 'á',
  '&eacute;': 'é',
  '&iacute;': 'í',
  '&oacute;': 'ó',
  '&uacute;': 'ú',
  '&ntilde;': 'ñ',
};

const aTexto = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (m) => entidades[m.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ')
    .trim();

export async function leerFuente(
  url: string,
  fetchImpl: typeof fetch = ((entrada: string, init?: RequestInit) =>
    guardedFetch(String(entrada), init ?? {})) as unknown as typeof fetch,
): Promise<FuenteLeida> {
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/pdf,*/*' },
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
    });
    const tipo = (res.headers.get('content-type') ?? '').toLowerCase();
    if (res.status === 404 || res.status === 410) {
      return { url, estado: 'no_existe', http: res.status, motivo: `HTTP ${res.status}: la URL no corresponde a ningún documento` };
    }
    if (!res.ok) {
      return { url, estado: 'sin_acceso', http: res.status, motivo: `HTTP ${res.status}: el servidor no entrega el documento` };
    }
    if (tipo.includes('pdf')) {
      return { url, estado: 'pdf', http: res.status, motivo: 'documento PDF: este lector no extrae su texto' };
    }
    const cuerpo = await res.text();
    const texto = aTexto(cuerpo);
    return { url, estado: 'texto', http: res.status, texto };
  } catch (err) {
    const motivo = err instanceof Error ? err.message : String(err);
    return { url, estado: 'sin_acceso', motivo: `no se pudo conectar: ${motivo}` };
  }
}
