/**
 * Caché en disco de la investigación que se paga.
 *
 * Dos cosas cuestan dinero y no cambian dentro del día:
 *  - el brief: una llamada al modelo de ~5.000 tokens;
 *  - el volumen de Ahrefs: se cobra por fila devuelta.
 *
 * Reintentar una corrida que falló después del brief no debe volver a pagar
 * ninguna de las dos. Todo va con caducidad y con la consulta y la URL como
 * parte de la clave: reutilizar el brief de otra URL mezcla dos trabajos y
 * produce un artículo sobre el tema equivocado.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const TTL_DIA_MS = 24 * 60 * 60 * 1000;

type ConFecha = { at: number };

/** Escribe el dato con su marca de tiempo (la caducidad se mide desde aquí). */
export function guardarCache(archivo: string, datos: Record<string, unknown>): void {
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, JSON.stringify({ at: Date.now(), ...datos }), 'utf8');
}

/** Devuelve el dato si existe y no ha caducado; null si no hay o está viejo. */
export function leerCacheFresca<T extends ConFecha>(archivo: string, ttlMs = TTL_DIA_MS, ahora = Date.now()): T | null {
  if (!existsSync(archivo)) return null;
  try {
    const datos = JSON.parse(readFileSync(archivo, 'utf8')) as T;
    if (typeof datos.at !== 'number') return null;
    if (ahora - datos.at >= ttlMs) return null;
    return datos;
  } catch {
    // Archivo a medio escribir o corrupto: se trata como «no hay caché».
    return null;
  }
}

export type BriefGuardado = {
  at: number;
  /** Consulta del trabajo: el brief es de una consulta, no de un mercado. */
  query: string;
  /** URL objetivo: si la corrida descendió a otra, este brief no sirve. */
  url: string;
  briefMd: string;
  confianza: number | null;
  /**
   * El brief estructurado (outline, interlinks, productos). Sin él, una corrida
   * reanudada perdería el contrato de estructura y volvería a improvisar.
   */
  brief?: unknown;
};

/** Nombre de archivo estable por trabajo (el id lleva «::», no vale tal cual). */
export function rutaBriefCache(dir: string, jobId: string): string {
  const limpio = jobId.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return join(dir, `${limpio}.json`);
}

/**
 * Brief del mismo trabajo, si sigue vigente. Se exige que coincidan consulta y
 * URL: un brief de «contalink» usado para «constancia de situación fiscal» es
 * peor que no tener brief.
 */
export function leerBriefReutilizable(
  archivo: string,
  esperado: { query: string; url: string },
  ttlMs = TTL_DIA_MS,
  ahora = Date.now(),
): BriefGuardado | null {
  const guardado = leerCacheFresca<BriefGuardado>(archivo, ttlMs, ahora);
  if (!guardado) return null;
  if (guardado.query !== esperado.query || guardado.url !== esperado.url) return null;
  if (typeof guardado.briefMd !== 'string' || guardado.briefMd.trim() === '') return null;
  return guardado;
}

export function guardarBrief(
  archivo: string,
  datos: { query: string; url: string; briefMd: string; confianza: number | null; brief?: unknown },
): void {
  guardarCache(archivo, datos);
}
