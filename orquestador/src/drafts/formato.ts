/**
 * Diagnóstico de formato del cuerpo.
 *
 * El formato nuevo de IE tiene una ficha de datos clave, tablas, tarjetas y
 * bloques de aviso. Los artículos viejos son prosa con algún H3: cuando se
 * intervienen solo se les cambia el título, así que se quedan con el formato
 * anterior indefinidamente.
 *
 * Esto mide y nombra lo que falta. No reescribe nada.
 */

export type DiagnosticoFormato = {
  veredicto: 'NUEVO' | 'VIEJO';
  /** Ficha de datos clave (bloque «Dato clave» del formato actual). */
  ficha: boolean;
  tablas: number;
  tarjetas: number;
  pasos: number;
  /** Bloques de aviso o tip. */
  avisos: number;
  /** Párrafos de más de 90 palabras: en el formato nuevo se parten o se tabulan. */
  parrafosLargos: number;
  /** Qué habría que añadir, en lenguaje de trabajo. */
  faltantes: string[];
};

const contar = (html: string, patron: RegExp): number => (html.match(patron) ?? []).length;

export function diagnosticarFormato(html: string): DiagnosticoFormato {
  const ficha = /class="box"/i.test(html) && /class="tag"/i.test(html);
  const tablas = contar(html, /<table\b/gi);
  const tarjetas = contar(html, /class="card/gi);
  const pasos = contar(html, /<ol\b/gi);
  const avisos = contar(html, /<aside\b/gi);

  const parrafosLargos = (html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/gi) ?? []).filter((bloque) => {
    const texto = bloque.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return texto.split(' ').filter(Boolean).length > 90;
  }).length;

  const visuales = tablas + tarjetas + pasos + avisos;
  const faltantes: string[] = [];
  if (!ficha) faltantes.push('ficha de datos clave después de la introducción');
  if (tablas === 0) faltantes.push('al menos una tabla con los datos que ya están en prosa');
  if (tarjetas === 0 && pasos === 0) faltantes.push('tarjetas o pasos para el procedimiento');
  if (parrafosLargos >= 3) faltantes.push(`${parrafosLargos} párrafos de más de 90 palabras`);

  // Viejo si no tiene ficha o si casi no hay piezas visuales. Un artículo con
  // ficha y una tabla ya se considera del formato actual.
  const veredicto = !ficha || visuales < 2 ? 'VIEJO' : 'NUEVO';

  return { veredicto, ficha, tablas, tarjetas, pasos, avisos, parrafosLargos, faltantes };
}

/** Una línea para el log y para el motivo del candidato. */
export function resumenFormato(d: DiagnosticoFormato): string {
  if (d.veredicto === 'NUEVO') {
    return `formato actual (ficha ${d.ficha ? 'sí' : 'no'} · ${d.tablas} tabla(s) · ${d.tarjetas + d.pasos + d.avisos} pieza(s) visual(es))`;
  }
  return `formato viejo: falta ${d.faltantes.join(' · ')}`;
}
