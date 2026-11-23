/**
 * Criterios de revisión editorial (los controles del documento de reglamentación).
 *
 * Distinción que este módulo mantiene a rajatabla: un control dice **qué hay que
 * comprobar**, no qué dice la ley. Si un control viaja al prompt como si fuera la
 * norma, el redactor acaba afirmando cosas que la fuente no dice — el error que
 * estos controles existen para evitar.
 *
 * Los controles de mercado se aplican solo a su mercado: los cinco de remisiones
 * son de México y no se copian a Panamá ni a Venezuela.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type ControlGeneral = {
  id: string;
  regla: string;
  detalle?: string;
};

export type ControlMercado = {
  id: string;
  tema: string;
  regla: string;
  condiciones?: string;
  referencia?: string;
  /** Id de la fuente en `config/official-sources/<mercado>.json`. */
  fuenteId?: string;
};

export type Controles = {
  version: string;
  generales: ControlGeneral[];
  mercado: ControlMercado[];
};

const VACIO: Controles = { version: '', generales: [], mercado: [] };

type Crudo = {
  version?: string;
  generales?: ControlGeneral[];
  porMercado?: Record<string, ControlMercado[]>;
};

/** Lee los controles del mercado. Sin archivo, devuelve vacío: no inventa reglas. */
export function cargarControles(dir: string, marketId: string): Controles {
  const ruta = join(dir, 'controles.json');
  if (!existsSync(ruta)) return VACIO;
  try {
    const crudo = JSON.parse(readFileSync(ruta, 'utf8')) as Crudo;
    const generales = (crudo.generales ?? []).filter((c) => c?.id && c?.regla);
    const mercado = (crudo.porMercado?.[marketId] ?? []).filter((c) => c?.id && c?.regla);
    return { version: crudo.version ?? '', generales, mercado };
  } catch {
    return VACIO;
  }
}

/**
 * Bloque para el prompt. Se declara explícitamente que son criterios de revisión:
 * si el redactor los lee como hechos, escribe reglas que ninguna fuente respalda.
 */
export function bloqueControles(c: Controles, marketId: string): string {
  if (c.generales.length === 0 && c.mercado.length === 0) return '';
  const lineas: string[] = [
    'CRITERIOS DE REVISIÓN (no son afirmaciones del artículo)',
    'Son comprobaciones que tu texto debe poder superar. No los cites como si fueran la norma:',
    'la norma se cita solo por el artículo concreto que aparezca en las fuentes entregadas.',
    '',
    'Generales:',
    ...c.generales.map((g) => `- ${g.regla}${g.detalle ? ` ${g.detalle}` : ''}`),
  ];
  if (c.mercado.length > 0) {
    lineas.push('', `Solo para ${marketId.toUpperCase()} (no los apliques a otros mercados):`);
    for (const m of c.mercado) {
      lineas.push(`- ${m.tema}${m.referencia ? ` (${m.referencia})` : ''}: ${m.regla}`);
      if (m.condiciones) lineas.push(`  Condición: ${m.condiciones}`);
    }
  }
  lineas.push(
    '',
    'Si una afirmación no se puede comprobar con la fuente entregada, no la escribas: deja el',
    'enunciado general, sin cifra, plazo ni conclusión legal, y dilo así en el texto.',
  );
  return lineas.join('\n');
}

/** Huellas de una fuente del catálogo, para no citar un id que no existe. */
export function fuentesCitadas(c: Controles): string[] {
  return [...new Set(c.mercado.map((m) => m.fuenteId).filter((x): x is string => Boolean(x)))];
}
