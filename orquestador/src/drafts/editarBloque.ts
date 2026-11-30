/**
 * Edición de UNA sección sobre el HTML vivo.
 *
 * Es el camino que faltaba: el agente solo sabía cambiar título/meta o rehacer
 * el artículo entero, y rehacerlo destruye tablas, listas y fuentes que el plan
 * pide conservar. Aquí se reemplaza un bloque y todo lo demás queda byte a byte
 * igual —por construcción, no por confianza en el modelo—.
 *
 * El fragmento lo compone el sistema con `renderComponent`, a partir de la
 * misma estructura que usa el redactor: el modelo nunca escribe HTML.
 */

import { esc, renderComponent, type ComponentSpec } from './html.ts';

export type SeccionEditada = {
  h2: string;
  paragraphs: string[];
  component?: ComponentSpec;
  h3?: Array<{ text: string; paragraphs: string[] }>;
};

export type Bloque = {
  /** Texto del H2 que abre el bloque; null para la introducción. */
  ancla: string | null;
  html: string;
  inicio: number;
};

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const texto = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Parte el artículo en bloques por sus H2. */
export function dividirEnBloques(html: string): Bloque[] {
  const marcas = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => ({
    pos: m.index ?? 0,
    fin: (m.index ?? 0) + m[0].length,
    ancla: texto(m[1] ?? ''),
  }));
  if (marcas.length === 0) return [{ ancla: null, html, inicio: 0 }];

  const bloques: Bloque[] = [];
  const intro = html.slice(0, marcas[0]!.pos);
  if (intro.trim() !== '') bloques.push({ ancla: null, html: intro, inicio: 0 });
  for (let i = 0; i < marcas.length; i += 1) {
    const actual = marcas[i]!;
    const siguiente = marcas[i + 1];
    bloques.push({
      ancla: actual.ancla,
      html: html.slice(actual.pos, siguiente ? siguiente.pos : html.length),
      inicio: actual.pos,
    });
  }
  return bloques;
}

const STOP = new Set(['para', 'como', 'este', 'esta', 'sobre', 'desde', 'entre', 'cuando', 'donde', 'porque', 'otra', 'otro']);
const tokens = (s: string): string[] => norm(s).split(' ').filter((t) => t.length > 3 && !STOP.has(t));

/**
 * Elige el bloque que la hipótesis quiere tocar. Se compara la pista con cada
 * H2 y se exige al menos una palabra en común: sin coincidencia no se adivina
 * (se devuelve null y el llamador añade una sección nueva).
 */
export function elegirBloque(html: string, pista: string): { ancla: string; puntuacion: number } | null {
  const buscados = tokens(pista);
  if (buscados.length === 0) return null;
  let mejor: { ancla: string; puntuacion: number } | null = null;
  for (const b of dividirEnBloques(html)) {
    if (!b.ancla) continue;
    const propios = tokens(b.ancla);
    const comunes = buscados.filter((t) => propios.includes(t)).length;
    if (comunes === 0) continue;
    const puntuacion = comunes / Math.max(1, propios.length);
    if (!mejor || puntuacion > mejor.puntuacion) mejor = { ancla: b.ancla, puntuacion };
  }
  return mejor;
}

/** El fragmento HTML de una sección, con los mismos componentes del redactor. */
export function renderSeccion(s: SeccionEditada): string {
  const partes: string[] = [`<h2>${esc(s.h2)}</h2>`];
  for (const p of s.paragraphs) partes.push(`<p>${esc(p)}</p>`);
  if (s.component) partes.push(renderComponent(s.component));
  for (const sub of s.h3 ?? []) {
    partes.push(`<h3>${esc(sub.text)}</h3>`);
    for (const p of sub.paragraphs) partes.push(`<p>${esc(p)}</p>`);
  }
  return partes.join('\n');
}

/** Lo mínimo que debe traer una sección para poder publicarse. */
export function validarSeccion(s: SeccionEditada, anclasExistentes: string[] = []): string[] {
  const errores: string[] = [];
  if (s.h2.trim() === '') errores.push('la sección no tiene H2');
  if (s.paragraphs.length < 2) errores.push('la sección necesita al menos dos párrafos');
  const palabras = [s.h2, ...s.paragraphs, ...(s.h3 ?? []).flatMap((h) => [h.text, ...h.paragraphs])]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  if (palabras < 120) errores.push(`la sección es demasiado corta: ${palabras} palabras (mínimo 120)`);
  const repetida = anclasExistentes.some((a) => norm(a) === norm(s.h2));
  if (repetida) errores.push(`ya existe una sección con ese H2: «${s.h2}»`);
  return errores;
}

const unico = (html: string, ancla: string): number[] =>
  dividirEnBloques(html)
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => b.ancla && norm(b.ancla) === norm(ancla))
    .map(({ i }) => i);

/**
 * Reemplaza el bloque con ese H2 y devuelve el artículo completo. Si el ancla
 * no existe o está repetida no se toca nada: adivinar el bloque equivocado es
 * peor que no editar.
 */
export function reemplazarSeccion(
  html: string,
  ancla: string,
  fragmento: string,
): { ok: boolean; html: string; error?: string; removido?: string } {
  const indices = unico(html, ancla);
  if (indices.length === 0) return { ok: false, html, error: `no hay ninguna sección con el H2 «${ancla}»` };
  if (indices.length > 1) return { ok: false, html, error: `hay ${indices.length} secciones con el H2 «${ancla}»: elige una` };

  const bloques = dividirEnBloques(html);
  const i = indices[0]!;
  const bloque = bloques[i]!;
  const siguiente = bloques[i + 1];
  const inicio = bloque.inicio;
  const fin = siguiente ? siguiente.inicio : html.length;
  return {
    ok: true,
    html: `${html.slice(0, inicio)}${fragmento}\n${html.slice(fin)}`.trimEnd(),
    // Trozo que sale del artículo: quien reemplaza decide si hay algo que no
    // puede regenerar y hay que devolverlo (ver `bloquesNoRegenerables`).
    removido: html.slice(inicio, fin),
  };
}

/**
 * Bloques del original que una sección nueva NO puede volver a escribir.
 *
 * El renderer sabe escribir párrafos, encabezados, tablas, listas, pasos,
 * tarjetas y la ficha. Lo que no sabe: acordeones (`wp:details`), HTML propio de
 * un plugin, shortcodes, incrustados. Si un reemplazo de sección se los lleva por
 * delante, el gate de preservación lo bloquea (`UNKNOWN_BLOCK_CHANGE`) y la
 * corrida muere con «se perdió un bloque no reconocido» (MX, 30-11: el acordeón
 * de «Preguntas frecuentes sobre el Sorteo El Buen Fin 2026»).
 *
 * Devuelve el HTML literal de esos bloques, en orden, para devolverlos dentro de
 * la sección nueva. Lo que el renderer sí sabe escribir (`paragraph`, `heading`,
 * `list`, `quote`, `table`, `image`, `separator`) no entra: repetirlo duplicaría
 * el texto.
 */
const NO_REGENERABLE = new Set([
  'details',
  'html',
  'shortcode',
  'embed',
  'video',
  'audio',
  'file',
  'cover',
  'media-text',
  'gallery',
  'accordion',
  'tabs',
  'button',
  'buttons',
  'toc',
  'table-of-contents',
  'wpcf7',
]);

export function bloquesNoRegenerables(trozo: string): string[] {
  const salida: string[] = [];
  for (const m of trozo.matchAll(/<!--\s*wp:([a-z0-9/_-]+)[\s\S]*?<!--\s*\/wp:\1\s*-->/gi)) {
    const nombre = (m[1] ?? '').toLowerCase();
    if (NO_REGENERABLE.has(nombre)) salida.push(m[0]);
  }
  return salida;
}

/** Añade una sección al final del artículo. */
export function agregarSeccion(html: string, fragmento: string): { ok: boolean; html: string; error?: string } {
  return { ok: true, html: `${html.trimEnd()}\n${fragmento}` };
}
