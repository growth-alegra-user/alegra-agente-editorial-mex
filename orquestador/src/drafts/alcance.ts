/**
 * Alcance de una intervención.
 *
 * El tamaño de la edición lo decide la hipótesis, no el modelo. Cuando la
 * hipótesis es de CTR («cambiar title y meta»), regenerar el artículo entero es
 * lo peor que se puede hacer: cambia tablas y listas que el plan pedía
 * conservar, el gate de preservación bloquea la escritura y se pagaron ~15.000
 * tokens para nada.
 *
 * MINIMAL    → solo título y meta descripción; el cuerpo se publica intacto.
 * SECTION    → un bloque del cuerpo además del título/meta.
 * STRUCTURAL → varios bloques o un activo (tabla, calculadora, checklist).
 */

export type Alcance = 'MINIMAL' | 'SECTION' | 'STRUCTURAL';

const RE_ESTRUCTURAL =
  /tabla|calculadora|simulador|herramienta|checklist|plantilla|infograf|reestructur|varios bloques|todo el art[ií]culo|nuevo bloque|reescribir el art[ií]culo|reescritura completa|de cero/i;

const RE_SECCION =
  /secci[oó]n|apartado|p[aá]rrafo|introducci[oó]n|subt[ií]tulo|\bh2\b|\bh3\b|ejemplo|añad|ampli|desarroll|profundiz|actualiz/i;

// `reescrib` suelto metía en STRUCTURAL la hipótesis más común de todas:
// «reescribir el title y la meta descripción». En Panamá eso provocó una
// reescritura completa que el plan bloqueó con 12 bloques fuera de sitio. El
// verbo no dice el alcance; el objeto sí.
const RE_MINIMO = /title|t[ií]tulo|meta|descripci[oó]n|snippet|ctr|fragmento/i;

/**
 * Sin declaración explícita se asume SECTION: es el camino que ya existe y no
 * toca el cuerpo por sorpresa. MINIMAL exige que la hipótesis lo diga.
 */
export function alcanceDeIntervencion(cambioMinimo: string): Alcance {
  const texto = cambioMinimo.trim();
  if (texto === '') return 'SECTION';
  if (RE_ESTRUCTURAL.test(texto)) return 'STRUCTURAL';
  if (RE_SECCION.test(texto)) return 'SECTION';
  if (RE_MINIMO.test(texto)) return 'MINIMAL';
  return 'SECTION';
}
