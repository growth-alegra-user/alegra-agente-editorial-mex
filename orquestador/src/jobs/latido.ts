/**
 * Latido de la corrida.
 *
 * El cron de Coolify no avisa cuando falla: si nadie mira, un mes sin latidos se
 * confunde con «no había nada que hacer». Aquí cada corrida deja constancia de
 * cuándo empezó, si la lanzó el cron o una persona, y cómo terminó. Con eso,
 * comprobar que el disparador automático funciona es leer un archivo.
 */

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Latido = {
  market: string;
  /** ISO de arranque. */
  inicio: string;
  /** `cron` cuando no hay terminal interactiva; `manual` cuando sí. */
  disparador: 'cron' | 'manual';
  fin?: string;
  /** `ok`, `fallido` o `sin-accion`. */
  resultado?: string;
  detalle?: string;
  pid: number;
};

/**
 * Un cron no tiene terminal interactiva; la pestaña Terminal de Coolify sí.
 * No es infalible, pero distingue lo que hoy no se distingue en ningún log.
 */
export function disparadorDe(esTty: boolean): 'cron' | 'manual' {
  return esTty ? 'manual' : 'cron';
}

export function registrarInicio(archivo: string, e: { market: string; disparador: 'cron' | 'manual'; ahora?: Date }): Latido {
  const latido: Latido = {
    market: e.market,
    inicio: (e.ahora ?? new Date()).toISOString(),
    disparador: e.disparador,
    pid: process.pid,
  };
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, JSON.stringify(latido, null, 2), 'utf8');
  return latido;
}

/** Cierra el latido y deja una línea por corrida, en orden. */
export function registrarFin(
  archivo: string,
  historial: string,
  resultado: string,
  detalle?: string,
  ahora = new Date(),
): Latido | null {
  const latido = leerLatido(archivo);
  if (!latido) return null;
  const cerrado: Latido = {
    ...latido,
    fin: ahora.toISOString(),
    resultado,
    ...(detalle ? { detalle: detalle.slice(0, 300) } : {}),
  };
  writeFileSync(archivo, JSON.stringify(cerrado, null, 2), 'utf8');
  mkdirSync(dirname(historial), { recursive: true });
  appendFileSync(
    historial,
    `${cerrado.inicio} · ${cerrado.market} · ${cerrado.disparador} · ${resultado}${detalle ? ` · ${detalle.slice(0, 120)}` : ''}\n`,
    'utf8',
  );
  return cerrado;
}

export function leerLatido(archivo: string): Latido | null {
  try {
    const datos = JSON.parse(readFileSync(archivo, 'utf8')) as Latido;
    return typeof datos?.inicio === 'string' && typeof datos?.market === 'string' ? datos : null;
  } catch {
    return null;
  }
}

/** Horas desde el último arranque; null si no hay latido. */
export function horasSinLatido(latido: Latido | null, ahora = new Date()): number | null {
  if (!latido) return null;
  const t = new Date(latido.inicio).getTime();
  if (!Number.isFinite(t)) return null;
  return (ahora.getTime() - t) / 3_600_000;
}
