/**
 * Plan de edición: el redactor no recibe «optimiza esto», recibe instrucciones
 * por bloque. Si toca algo fuera del plan, la publicación se bloquea.
 */

import type { Activo } from './preservacion.ts';

export type PlanEdicion = {
  preserveExactly: string[];
  preserveFunctionally: string[];
  updateBlocks: string[];
  addBlocks: string[];
  removeBlocks: string[];
  approvedAssetRemovalIds: string[];
  claimsToVerify: string[];
  coverageGaps: string[];
  reasonPerChange: Array<{ bloque: string; accion: string; motivo: string }>;
};

const texto = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Construye el plan mínimo a partir de los activos y de las brechas detectadas. */
export function construirPlanEdicion(e: {
  activos: Activo[];
  brechas: string[];
  claims?: string[];
}): PlanEdicion {
  const protegidos = e.activos.filter((a) => a.politica === 'PROTECTED' || a.politica === 'UNKNOWN_PROTECTED');
  const preservables = e.activos.filter((a) => a.politica === 'PRESERVE_BY_DEFAULT');

  return {
    preserveExactly: protegidos.map((a) => `${a.tipo}: ${a.muestra}`),
    preserveFunctionally: preservables.map((a) => `${a.tipo}: ${a.muestra}`),
    updateBlocks: e.brechas.filter((b) => /title|meta|intro|apertura|respuesta/i.test(b)),
    addBlocks: e.brechas.filter((b) => /falta|añadir|tabla|ejemplo|calendario|checklist|fuente/i.test(b)),
    removeBlocks: [],
    approvedAssetRemovalIds: [],
    claimsToVerify: e.claims ?? [],
    coverageGaps: e.brechas,
    reasonPerChange: e.brechas.map((b) => ({ bloque: b, accion: 'añadir o corregir', motivo: b })),
  };
}

/** Texto que se inyecta en el prompt del redactor. */
export function instruccionesPlan(plan: PlanEdicion, activos: Activo[]): string {
  const lista = (xs: string[]): string => (xs.length > 0 ? xs.map((x) => `  - ${x}`).join('\n') : '  - (ninguno)');
  const tablas = activos.filter((a) => a.tipo === 'TABLA');
  return [
    '',
    'PLAN DE EDICIÓN OBLIGATORIO — esta es una optimización, no una reescritura.',
    '',
    'CONSERVA EXACTAMENTE (no lo reescribas, no lo resumas, no lo muevas):',
    lista(plan.preserveExactly),
    '',
    'CONSERVA SU FUNCIÓN (puedes mejorar redacción, no eliminar):',
    lista(plan.preserveFunctionally),
    '',
    'BLOQUES QUE SE ACTUALIZAN:',
    lista(plan.updateBlocks),
    '',
    'BLOQUES QUE SE AÑADEN:',
    lista(plan.addBlocks),
    '',
    'AFIRMACIONES A VERIFICAR CONTRA FUENTE OFICIAL:',
    lista(plan.claimsToVerify),
    '',
    'PROHIBIDO: eliminar tablas, herramientas, listas de pasos, fuentes oficiales, imágenes o bloques que no entiendas.',
    tablas.length > 0
      ? `Hay ${tablas.length} tabla(s) en la versión actual: se conservan con sus filas (puedes actualizar datos con fuente, nunca sustituirlas por párrafos).`
      : '',
    'Si algo no está en este plan, no lo toques.',
    '',
  ]
    .filter((l) => l !== '')
    .join('\n');
}

/** ¿La propuesta respetó el plan? Devuelve los bloqueos. */
export function validarPlanCumplido(
  plan: PlanEdicion,
  antes: Activo[],
  despues: Activo[],
): Array<{ codigo: 'PLAN_VIOLATION' | 'ASSET_REMOVAL_BLOCKED'; detalle: string }> {
  const bloqueos: Array<{ codigo: 'PLAN_VIOLATION' | 'ASSET_REMOVAL_BLOCKED'; detalle: string }> = [];
  const idsDespues = new Set(despues.map((a) => a.assetId));

  for (const a of antes) {
    if (idsDespues.has(a.assetId)) continue;
    if (plan.approvedAssetRemovalIds.includes(a.assetId)) continue;
    bloqueos.push({
      codigo: 'ASSET_REMOVAL_BLOCKED',
      detalle: `desapareció ${a.tipo.toLowerCase()} (${texto(a.muestra)}) que el plan pedía conservar`,
    });
  }

  // El plan no puede autorizar retirar lo que él mismo protege.
  for (const id of plan.approvedAssetRemovalIds) {
    const activo = antes.find((a) => a.assetId === id);
    if (activo && (activo.politica === 'PROTECTED' || activo.politica === 'UNKNOWN_PROTECTED')) {
      bloqueos.push({
        codigo: 'PLAN_VIOLATION',
        detalle: `el plan intenta retirar un activo protegido: ${activo.tipo} (${texto(activo.muestra)})`,
      });
    }
  }

  return bloqueos;
}
