/**
 * ANEXAR EN VEZ DE REESCRIBIR.
 *
 * Una actualización normativa casi nunca pide un artículo nuevo: pide las
 * secciones que faltan. Reescribir el cuerpo entero es lo que rompía el contrato
 * de preservación —27-11: tres intentos de Venezuela, 54 bloques protegidos
 * eliminados en cada uno, y el artículo sin tocar—.
 *
 * Aquí no se regenera nada: del borrador se toman **solo las secciones que el
 * artículo publicado no tiene**, y se insertan antes de las preguntas frecuentes
 * o de las fuentes. El HTML original se conserva literalmente, así que ningún
 * bloque protegido puede desaparecer: el resultado solo crece.
 */

const normalizar = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const palabras = (s: string): string[] =>
  normalizar(s)
    .split(' ')
    .filter((w) => w.length > 3);

/** ¿El título ya existe en el original? (70 % de sus palabras significativas) */
function yaExiste(titulo: string, titulosOriginales: string[]): boolean {
  const buscadas = palabras(titulo);
  if (buscadas.length === 0) return true;
  for (const t of titulosOriginales) {
    const hay = new Set(palabras(t));
    const aciertos = buscadas.filter((w) => hay.has(w)).length;
    if (aciertos / buscadas.length >= 0.7) return true;
  }
  return false;
}

type Seccion = { titulo: string; html: string };

function secciones(html: string): Seccion[] {
  const trozos = html.split(/(?=<h2[\s>])/i);
  const salida: Seccion[] = [];
  for (const trozo of trozos) {
    const m = trozo.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    if (!m) continue;
    const titulo = normalizar(m[1] ?? '');
    if (!titulo) continue;
    salida.push({ titulo, html: trozo.trim() });
  }
  return salida;
}

/** Índice del H2 donde deben entrar las secciones nuevas (FAQ o fuentes). */
function puntoDeInsercion(original: string): number {
  const cierre = original.search(/<h2[^>]*>[^<]*(preguntas frecuentes|fuentes|en resumen)/i);
  return cierre === -1 ? original.length : cierre;
}

export type Mezcla = {
  html: string;
  /** Títulos de las secciones que se añadieron. */
  anadidas: string[];
  /** Títulos del borrador que ya estaban y por tanto se descartaron. */
  descartadas: number;
};

/**
 * Devuelve el artículo publicado **más** las secciones nuevas del borrador.
 * Nunca devuelve menos que el original.
 */
export function mezclarSecciones(original: string, borrador: string): Mezcla {
  if (!original.trim() || !borrador.trim()) {
    return { html: original, anadidas: [], descartadas: 0 };
  }
  const originales = secciones(original);
  const titulosOriginales = originales.map((s) => s.titulo);
  const delBorrador = secciones(borrador);

  const nuevas = delBorrador.filter((s) => !yaExiste(s.titulo, titulosOriginales));
  const descartadas = delBorrador.length - nuevas.length;
  if (nuevas.length === 0) return { html: original, anadidas: [], descartadas };

  const corte = puntoDeInsercion(original);
  const antes = original.slice(0, corte).replace(/\s+$/, '');
  const despues = original.slice(corte);
  const bloque = nuevas.map((s) => s.html).join('\n\n');

  return {
    html: `${antes}\n\n${bloque}\n\n${despues}`.trim(),
    anadidas: nuevas.map((s) => s.titulo),
    descartadas,
  };
}
