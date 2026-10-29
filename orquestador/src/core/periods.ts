/**
 * Ventanas de fechas para comparaciones.
 * Todo es puro: la fecha "ahora" se inyecta, nunca se lee del reloj.
 */

export type Window = { start: string; end: string; days: number };

const MS_DAY = 86_400_000;

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function subDays(d: Date, days: number): Date {
  return new Date(d.getTime() - days * MS_DAY);
}

/**
 * GSC publica datos con 2–3 días de retraso. Pedir hasta "hoy" devuelve días
 * vacíos y hace que toda comparación parezca una caída. Por eso se corre la
 * ventana hacia atrás por el lag declarado.
 */
export function reportingCutoff(now: Date, lagDays = 3): Date {
  return subDays(now, lagDays);
}

/** Ventana de `days` días que termina en el corte de reporte. */
export function windowEndingAt(end: Date, days: number): Window {
  return { start: isoDate(subDays(end, days - 1)), end: isoDate(end), days };
}

/** Ventana inmediatamente anterior, de la misma longitud. */
export function previousWindow(w: Window): Window {
  const end = subDays(new Date(`${w.start}T00:00:00Z`), 1);
  const start = subDays(end, w.days - 1);
  return { start: isoDate(start), end: isoDate(end), days: w.days };
}
