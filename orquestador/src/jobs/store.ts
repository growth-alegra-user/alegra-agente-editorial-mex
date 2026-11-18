/**
 * Estado de trabajo persistente.
 *
 * Cada unidad de trabajo es un «job» identificado por mercado + tipo + objetivo.
 * El identificador es determinista: repetir una corrida no crea trabajos nuevos,
 * reanuda los que quedaron a medias y omite los ya terminados.
 *
 * Una falla se guarda como `fallido` con su error: nunca queda como completada.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type JobStatus =
  | 'pendiente'
  | 'en_curso'
  | 'hecho'
  | 'fallido'
  | 'necesita_datos'
  | 'omitido'
  /** El gateway rechazó la llamada por presupuesto o cuota (HTTP 429).
   *  No es un fallo del artículo: no cuenta como intento y se reintenta solo. */
  | 'bloqueado_cuota';

export type JobKind = 'intervencion' | 'nuevo' | 'investigar';

export type JobSource = { url: string; what: string; consultedAt: string };

export type Job = {
  id: string;
  marketId: string;
  kind: JobKind;
  /** Slug de la entrada o la consulta que origina el trabajo. */
  target: string;
  status: JobStatus;
  /** Último paso alcanzado: sirve para reanudar. */
  step: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  decision?: string;
  reason?: string;
  evidence?: Record<string, unknown>;
  sources?: JobSource[];
  result?: Record<string, unknown>;
  error?: string;
};

export type State = {
  version: 1;
  updatedAt: string;
  jobs: Record<string, Job>;
};

export function jobId(marketId: string, kind: JobKind, target: string): string {
  const limpio = target
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${marketId}::${kind}::${limpio}`;
}

export function loadState(path: string): State {
  if (!existsSync(path)) return { version: 1, updatedAt: new Date().toISOString(), jobs: {} };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as State;
    if (!raw.jobs) return { version: 1, updatedAt: new Date().toISOString(), jobs: {} };
    return raw;
  } catch {
    // Estado corrupto: se arranca limpio pero se avisa quien llama.
    return { version: 1, updatedAt: new Date().toISOString(), jobs: {} };
  }
}

/** Escritura atómica: escribe a temporal y renombra. Evita estados a medias. */
export function saveState(path: string, state: State): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  const final: State = { ...state, updatedAt: new Date().toISOString() };
  writeFileSync(tmp, JSON.stringify(final, null, 2), 'utf8');
  renameSync(tmp, path);
}

export function isTerminal(status: JobStatus): boolean {
  return status === 'hecho' || status === 'fallido' || status === 'omitido' || status === 'necesita_datos';
}

/**
 * Solo `hecho` y `omitido` cierran un trabajo para siempre.
 * `fallido` y `necesita_datos` NO son éxito: deben reintentarse, o un error
 * transitorio dejaría la tarea muerta. Tras N intentos se pide intervención.
 */
export function isCompleted(status: JobStatus): boolean {
  return status === 'hecho' || status === 'omitido';
}

export const MAX_INTENTOS = 3;

export function upsert(state: State, job: Job): State {
  state.jobs[job.id] = job;
  return state;
}

export function createJob(marketId: string, kind: JobKind, target: string, now = new Date()): Job {
  const ts = now.toISOString();
  return {
    id: jobId(marketId, kind, target),
    marketId,
    kind,
    target,
    status: 'pendiente',
    step: 'creado',
    attempts: 0,
    createdAt: ts,
    updatedAt: ts,
  };
}

export function touch(job: Job, step: string, patch: Partial<Job> = {}, now = new Date()): Job {
  return { ...job, ...patch, step, updatedAt: now.toISOString() };
}

export function pending(state: State): Job[] {
  return Object.values(state.jobs).filter((j) => !isTerminal(j.status));
}

export function summary(state: State): Record<JobStatus, number> {
  const base: Record<JobStatus, number> = {
    pendiente: 0,
    en_curso: 0,
    hecho: 0,
    fallido: 0,
    necesita_datos: 0,
    omitido: 0,
    bloqueado_cuota: 0,
  };
  for (const j of Object.values(state.jobs)) base[j.status] += 1;
  return base;
}
