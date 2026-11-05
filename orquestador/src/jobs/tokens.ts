/**
 * Presupuesto de tokens del día, por mercado.
 *
 * Un techo compartido hace que el primer mercado que corre se coma el
 * presupuesto de los otros dos: el 6-nov México gastó 47.736 tokens en un
 * artículo que no publicó y Panamá se quedó sin brief aunque su artículo costaba
 * 13.500. Con un archivo por mercado, cada uno tiene su margen y el que falla no
 * deja sin trabajar a los demás.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export type Consumo = { fecha: string; tokens: number };

export const hoyIso = (ahora = new Date()): string => ahora.toISOString().slice(0, 10);

/** Archivo de consumo de un mercado (`data/estado/tokens/<mercado>.json`). */
export const archivoTokens = (raiz: string, marketId: string): string =>
  join(raiz, 'data', 'estado', 'tokens', `${marketId}.json`);

/** Lo gastado hoy en ese mercado. Un archivo de ayer cuenta como cero. */
export function leerGastado(archivo: string, hoy: string): number {
  try {
    const t = JSON.parse(readFileSync(archivo, 'utf8')) as Partial<Consumo>;
    if (t.fecha !== hoy || typeof t.tokens !== 'number' || !Number.isFinite(t.tokens)) return 0;
    return Math.max(0, t.tokens);
  } catch {
    return 0;
  }
}

/** Suma lo gastado y devuelve el total del día. Se anota al gastar, no al final. */
export function sumarGastado(archivo: string, hoy: string, tokens: number): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return leerGastado(archivo, hoy);
  const total = leerGastado(archivo, hoy) + tokens;
  try {
    mkdirSync(dirname(archivo), { recursive: true });
    writeFileSync(archivo, JSON.stringify({ fecha: hoy, tokens: total }), 'utf8');
  } catch {
    /* si no se puede anotar, el techo sigue funcionando con lo que ya había */
  }
  return total;
}
