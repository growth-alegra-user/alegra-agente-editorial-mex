/**
 * Backlog de lead magnets propuestos por el agente.
 *
 * El redactor tiene prohibido prometer una descarga que no existe: si no hay una
 * herramienta real en `config/tools/<mercado>.json`, el artículo no la menciona.
 * Pero esa prohibición lo dejaba mudo y el 20 % de la mezcla nunca se cumplía.
 *
 * Aquí se guarda **la propuesta**: qué herramienta convendría construir para ese
 * tema, con qué datos y para qué consulta. No se publica en el artículo; se
 * acumula para que alguien la construya y, cuando exista, se dé de alta en el
 * catálogo y el agente empiece a usarla.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type PropuestaLeadMagnet = {
  /** Nombre corto de la herramienta. */
  nombre: string;
  /** calculadora | plantilla | checklist | generador | guia */
  tipo: string;
  /** Qué problema resuelve para la pyme. */
  resuelve: string;
  /** Qué datos pide al usuario y qué le devuelve. */
  entradas?: string;
  salida?: string;
  /** Consulta o tema del artículo que la motivó. */
  consulta: string;
  /** Mercado donde aplica. */
  mercado: string;
  /** ISO de la primera vez que se propuso. */
  propuesto: string;
  /** Cuántas veces ha vuelto a aparecer. */
  veces: number;
};

const ruta = (root: string, mercado: string): string => join(root, 'data', 'lead-magnets', `${mercado}.json`);

const clave = (nombre: string): string =>
  nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function leerPropuestas(root: string, mercado: string): PropuestaLeadMagnet[] {
  const p = ruta(root, mercado);
  if (!existsSync(p)) return [];
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as PropuestaLeadMagnet[];
  } catch {
    return [];
  }
}

/**
 * Guarda una propuesta. Si ya estaba, no la duplica: sube el contador y refresca
 * el texto, que es la señal de que ese tema insiste y conviene construirlo.
 */
export function guardarPropuesta(
  root: string,
  mercado: string,
  propuesta: Omit<PropuestaLeadMagnet, 'mercado' | 'propuesto' | 'veces'>,
): { guardada: PropuestaLeadMagnet; repetida: boolean } {
  const todas = leerPropuestas(root, mercado);
  const k = clave(propuesta.nombre);
  const existente = todas.find((p) => clave(p.nombre) === k);

  const guardada: PropuestaLeadMagnet = existente
    ? { ...existente, ...propuesta, mercado, veces: existente.veces + 1 }
    : { ...propuesta, mercado, propuesto: new Date().toISOString(), veces: 1 };

  const resto = todas.filter((p) => clave(p.nombre) !== k);
  try {
    mkdirSync(join(root, 'data', 'lead-magnets'), { recursive: true });
    writeFileSync(ruta(root, mercado), JSON.stringify([...resto, guardada], null, 1), 'utf8');
  } catch {
    /* si no se puede escribir, la propuesta se reporta igual en el aviso */
  }
  return { guardada, repetida: Boolean(existente) };
}

/** Línea para el aviso diario. */
export function lineaPropuesta(p: PropuestaLeadMagnet): string {
  return `· ${p.tipo.toUpperCase()} propuesta: «${p.nombre}» — ${p.resuelve}${p.veces > 1 ? ` (pedida ${p.veces} veces)` : ''}`;
}
