/**
 * Registro de aprobaciones.
 *
 * Append-only en JSONL: nunca se reescribe una línea. Si alguien aprueba dos
 * veces, quedan las dos. El estado vigente es la última decisión, y la historia
 * completa sirve como bitácora de auditoría.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Decision = 'APROBAR' | 'DESCARTAR';

export type ApprovalEvent = {
  at: string;
  nonce: string;
  fingerprint: string;
  marketId: string;
  url: string;
  action: string;
  decision: Decision;
  /** Quién decidió, si el sistema lo sabe. */
  actor: string;
  note?: string;
};

export function recordApproval(path: string, event: ApprovalEvent): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(event)}\n`, 'utf8');
}

export function readApprovals(path: string): ApprovalEvent[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      try {
        return JSON.parse(l) as ApprovalEvent;
      } catch {
        return null;
      }
    })
    .filter((e): e is ApprovalEvent => e !== null);
}

/** Última decisión por nonce: es el estado vigente. */
export function currentState(path: string): Map<string, ApprovalEvent> {
  const state = new Map<string, ApprovalEvent>();
  for (const e of readApprovals(path)) state.set(e.nonce, e);
  return state;
}

export function decisionFor(path: string, nonce: string): ApprovalEvent | undefined {
  return currentState(path).get(nonce);
}

/**
 * Propuestas pendientes: guardan el token firmado en el servidor para que la URL
 * del canal sea corta (`/a/<nonce>`) y el token no viaje nunca en un mensaje ni
 * en el historial del navegador.
 */
export type PendingEntry = {
  at: string;
  nonce: string;
  token: string;
  marketId: string;
  url: string;
  action: string;
  /** Qué se va a tocar exactamente, línea por línea. */
  plan?: string[];
  /** Salvaguardas que el plan respeta. */
  invariants?: string[];
  /** Nombre base del borrador en data/borradores (sin extensión). */
  draftSlug?: string;
};

export function registerPending(path: string, entry: PendingEntry): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(entry)}\n`, 'utf8');
}

/** Entrada pendiente vigente para un nonce (la última manda). */
export function pendingEntry(path: string, nonce: string): PendingEntry | undefined {
  if (!existsSync(path)) return undefined;
  let found: PendingEntry | undefined;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      const e = JSON.parse(line) as PendingEntry;
      if (e.nonce === nonce) found = e;
    } catch {
      /* línea corrupta: se ignora */
    }
  }
  return found;
}

/** Token vigente para un nonce (la última entrada manda). */
export function pendingToken(path: string, nonce: string): string | undefined {
  return pendingEntry(path, nonce)?.token;
}
