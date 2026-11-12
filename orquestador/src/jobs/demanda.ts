/**
 * Huecos de demanda: lo que la gente busca y el blog no tiene.
 *
 * Search Console solo enseña lo que ya rozamos; para un tema del que no hay ni una
 * URL, no hay fila. Ahrefs sí: `matching-terms` devuelve las búsquedas hermanas de
 * una semilla con su volumen. Esto convierte esa lista en candidatas de creación,
 * con dos frenos: que el blog no las cubra ya y que la dificultad permita competir.
 *
 * Es una función pura a propósito: el filtro se prueba sin red y sin gastar
 * unidades, y el que llama decide de dónde salen los términos.
 */

import { normalizarUrl } from '../core/urls.ts';

export type TerminoDemanda = { keyword: string; volume: number | null; difficulty: number | null };

export type HuecoDemanda = {
  consulta: string;
  volumen: number;
  dificultad: number | null;
  motivo: string;
};

export type OpcionesDemanda = {
  /** ¿El blog ya tiene una pieza que responde a esta consulta? */
  cubierta: (consulta: string) => boolean;
  /** Consultas ya trabajadas o descartadas: no se repiten. */
  descartadas?: Set<string>;
  volumenMinimo?: number;
  dificultadMaxima?: number;
  max?: number;
};

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Devuelve las que merecen un artículo: volumen suficiente, dificultad asumible,
 * sin dueño en el blog y sin haberse trabajado ya.
 *
 * La dificultad `null` se descarta: en Ahrefs eso es «sin dato», no «fácil», y
 * abrir un artículo sobre una consulta que no se puede medir es una apuesta.
 */
export function huecosDeDemanda(terminos: TerminoDemanda[], o: OpcionesDemanda): HuecoDemanda[] {
  const minimo = o.volumenMinimo ?? 300;
  const dificultadMaxima = o.dificultadMaxima ?? 45;
  const max = o.max ?? 4;
  const descartadas = o.descartadas ?? new Set<string>();
  const vistos = new Set<string>();
  const salida: HuecoDemanda[] = [];

  for (const t of terminos) {
    const consulta = t.keyword.trim();
    if (consulta.length < 8) continue;
    const clave = norm(consulta);
    if (clave === '' || vistos.has(clave)) continue;
    vistos.add(clave);
    if (descartadas.has(clave) || descartadas.has(consulta.toLowerCase())) continue;
    const volumen = t.volume ?? 0;
    if (volumen < minimo) continue;
    if (t.difficulty === null || t.difficulty > dificultadMaxima) continue;
    if (o.cubierta(consulta)) continue;
    salida.push({
      consulta,
      volumen,
      dificultad: t.difficulty,
      motivo: `${volumen.toLocaleString('es-MX')} búsquedas/mes en Ahrefs (dificultad ${t.difficulty}) y ninguna URL del blog la atiende`,
    });
  }

  return salida.sort((a, b) => b.volumen - a.volumen).slice(0, max);
}

/** Clave normalizada de una consulta, para no repetir el mismo trabajo. */
export const claveDeConsulta = (consulta: string): string => norm(consulta);
