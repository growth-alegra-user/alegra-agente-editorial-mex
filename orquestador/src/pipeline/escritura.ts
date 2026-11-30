/**
 * Núcleo de escritura seguro.
 *
 * Toda ruta que escribe pasa por aquí: base de edición → plan → guardas →
 * escritura → postflight → notificación. Si algo falla, restaura y para.
 * Los adaptadores se inyectan para poder probar sin tocar WordPress.
 */

import { gateLongitud, gateRegresion, inventarioActivos, type Activo, type Bloqueo } from '../drafts/preservacion.ts';
import { validarPlanCumplido, type PlanEdicion } from '../drafts/planEdicion.ts';

export type Snapshot = {
  postId: number;
  url: string;
  slug: string;
  status: string;
  title: string;
  html: string;
  modifiedGmt: string;
  meta?: { title?: string; description?: string; canonical?: string };
  featuredMediaId?: number;
};

export type EditingBase =
  | { mode: 'LIVE_OPTIMIZATION'; liveSnapshot: Snapshot }
  | {
      mode: 'REVISION_RECOVERY';
      liveSnapshot: Snapshot;
      recoverySnapshot: Snapshot;
      recoveryRevisionId: number;
      approvedRecoveryAssetIds: string[];
      approvalEvidence: { approvedBy: string; approvedAt: string; reason: string };
    };

export type Estado =
  | 'POSTFLIGHT_PASS'
  | 'POSTFLIGHT_FAILED'
  | 'RESTORE_STARTED'
  | 'RESTORE_PASS'
  | 'RESTORE_FAILED'
  | 'CONCURRENT_MODIFICATION'
  | 'HUMAN_INTERVENTION_REQUIRED'
  | 'PLAN_VIOLATION'
  | 'PRESERVATION_BLOCKED'
  | 'RECOVERY_NOT_AUTHORIZED'
  | 'RECOVERY_ASSET_NOT_APPROVED'
  | 'WRITE_FAILED';

export type Adaptadores = {
  leer: (slug: string) => Promise<Snapshot | null>;
  escribir: (
    postId: number,
    html: string,
    meta?: Snapshot['meta'],
  ) => Promise<{ ok: boolean; error?: string; postId?: number; link?: string }>;
  restaurar: (snap: Snapshot) => Promise<{ ok: boolean; error?: string }>;
  aBorrador?: (postId: number) => Promise<{ ok: boolean; error?: string }>;
  notificar: (texto: string) => Promise<void>;
  /** El ciclo tiene permiso explícito para pasar un post nuevo a borrador. */
  autorizaBorrador?: boolean;
};

export type Metricas = { lecturas: number; escrituras: number; restauraciones: number; notificaciones: number };

export type Resultado = {
  estado: Estado;
  metricas: Metricas;
  detalle: string[];
  activosGuardados: number;
  /** Id de la entrada escrita: en una entrada nueva el BEFORE no lo tiene. */
  postId?: number;
  /** Enlace publicado, si el adaptador lo devolvió. */
  link?: string;
  /**
   * Estado REAL que quedó en WordPress (`publish` / `draft`), leído con el
   * postflight. Sin esto el aviso anunciaba «publicado» cuando el paso de
   * reacción había dejado la pieza en borrador (o al revés).
   */
  estadoWp?: string;
};

/**
 * Construye la base de edición. La recuperación desde una revisión histórica
 * nunca se activa sola: exige revisión, motivo y activos aprobados.
 */
export function construirEditingBase(e: {
  live: Snapshot;
  recovery?: {
    snapshot: Snapshot;
    revisionId?: number;
    approvedAssetIds?: string[];
    evidence?: { approvedBy: string; approvedAt: string; reason: string };
  };
}): { ok: true; base: EditingBase } | { ok: false; estado: Estado; motivo: string } {
  if (!e.recovery) return { ok: true, base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: e.live } };

  const { revisionId, approvedAssetIds, evidence } = e.recovery;
  if (!revisionId) return { ok: false, estado: 'RECOVERY_NOT_AUTHORIZED', motivo: 'falta el identificador de la revisión' };
  if (!evidence?.approvedBy || !evidence.approvedAt || !evidence.reason) {
    return { ok: false, estado: 'RECOVERY_NOT_AUTHORIZED', motivo: 'falta approvalEvidence' };
  }
  if (!approvedAssetIds || approvedAssetIds.length === 0) {
    return { ok: false, estado: 'RECOVERY_NOT_AUTHORIZED', motivo: 'no hay activos aprobados para recuperar' };
  }
  return {
    ok: true,
    base: {
      mode: 'REVISION_RECOVERY',
      liveSnapshot: e.live,
      recoverySnapshot: e.recovery.snapshot,
      recoveryRevisionId: revisionId,
      approvedRecoveryAssetIds: approvedAssetIds,
      approvalEvidence: evidence,
    },
  };
}

/** Activos que el plan debe RECUPERAR (solo en recuperación aprobada). */
export function activosARecuperar(base: EditingBase): Activo[] {
  if (base.mode !== 'REVISION_RECOVERY') return [];
  const enVivo = new Set(inventarioActivos(base.liveSnapshot.html).map((a) => a.assetId));
  return inventarioActivos(base.recoverySnapshot.html)
    .filter((a) => base.approvedRecoveryAssetIds.includes(a.assetId))
    .filter((a) => !enVivo.has(a.assetId));
}

const texto = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

function postflight(e: {
  esperado: { slug: string; title: string; html: string };
  publicado: Snapshot;
  antes: Activo[];
  nuevos: boolean;
}): string[] {
  const errores: string[] = [];
  if (e.publicado.slug !== e.esperado.slug) errores.push(`slug distinto: ${e.publicado.slug} ≠ ${e.esperado.slug}`);
  if (e.nuevos && !e.publicado.postId) errores.push('la entrada nueva no tiene postId');
  if (!e.nuevos && e.publicado.status !== 'publish' && e.publicado.status !== 'draft') errores.push(`estado inesperado: ${e.publicado.status}`);
  if (texto(e.publicado.html).length < 200) errores.push('contenido publicado demasiado corto');
  // Los marcadores se buscan en el TEXTO VISIBLE, no en el HTML: un
  // `<input placeholder="…">` legítimo (calculadora incrustada) no es un
  // marcador pendiente. Y `TODO:` va SIN la opción `i`: con ella, la palabra
  // española «todo:» coincidía y se restauró una intervención entera por
  // escribir «todo: revisa el plazo» (el contenido no tenía nada).
  const visible = e.publicado.html.replace(/<[^>]+>/g, ' ');
  if (/\blorem\b/i.test(visible) || /placeholder/i.test(visible) || /TODO:/.test(visible) || /\[\s*\]/.test(visible)) {
    errores.push('quedó un placeholder');
  }
  if (e.publicado.title.trim().length < 15) errores.push('título vacío o demasiado corto');
  const vivos = new Set(inventarioActivos(e.publicado.html).map((a) => a.assetId));
  for (const a of e.antes) {
    if ((a.politica === 'PROTECTED' || a.politica === 'UNKNOWN_PROTECTED') && !vivos.has(a.assetId)) {
      errores.push(`se perdió ${a.tipo.toLowerCase()}: ${a.muestra.slice(0, 40)}`);
    }
  }

  // En una entrada NUEVA no hay BEFORE, así que el bucle de arriba no mira nada.
  // Lo que hay que comprobar es lo contrario: que la escritura no se comió lo que
  // la propuesta traía. Sin esto, un artículo nuevo se daba por bueno aunque
  // WordPress hubiera descartado su tabla de precios.
  if (e.nuevos) {
    for (const a of inventarioActivos(e.esperado.html)) {
      if (!vivos.has(a.assetId)) {
        errores.push(`la escritura no conservó ${a.tipo.toLowerCase()}: ${a.muestra.slice(0, 40)}`);
      }
    }
  }
  return errores;
}

/**
 * Escritura con garantías: no notifica nada hasta POSTFLIGHT_PASS.
 */
export async function escribirConGarantias(args: {
  base: EditingBase;
  propuesta: { html: string; title: string; meta?: Snapshot['meta'] };
  plan?: PlanEdicion;
  ad: Adaptadores;
  nuevo?: boolean;
}): Promise<Resultado> {
  const metricas: Metricas = { lecturas: 0, escrituras: 0, restauraciones: 0, notificaciones: 0 };
  const detalle: string[] = [];
  const { base, ad, propuesta } = args;
  const nuevo = args.nuevo === true;
  const antes = inventarioActivos(base.liveSnapshot.html);

  // 1. Concurrencia antes de nada.
  metricas.lecturas += 1;
  const vivo = await ad.leer(base.liveSnapshot.slug);
  if (!vivo) {
    detalle.push('no se pudo releer la entrada antes de escribir');
    return { estado: 'WRITE_FAILED', metricas, detalle, activosGuardados: 0 };
  }
  if (!nuevo && vivo.modifiedGmt !== base.liveSnapshot.modifiedGmt) {
    detalle.push(`modificada por otro proceso: ${base.liveSnapshot.modifiedGmt} → ${vivo.modifiedGmt}`);
    return { estado: 'CONCURRENT_MODIFICATION', metricas, detalle, activosGuardados: antes.length };
  }

  // 2. Recuperación: solo lo aprobado puede reincorporarse.
  const violaciones: Array<{ codigo: string; detalle: string }> = [];
  if (base.mode === 'REVISION_RECOVERY') {
    const permitidos = new Set(base.approvedRecoveryAssetIds);
    for (const a of inventarioActivos(propuesta.html)) {
      const yaEstaba = antes.some((x) => x.assetId === a.assetId);
      if (!yaEstaba && !permitidos.has(a.assetId)) {
        violaciones.push({ codigo: 'PLAN_VIOLATION', detalle: `activo no aprobado para recuperar: ${a.assetId}` });
      }
    }
  }

  // 3. Plan: si existe debe cumplirse.
  if (args.plan) {
    for (const v of validarPlanCumplido(args.plan, antes, inventarioActivos(propuesta.html))) {
      violaciones.push({ codigo: v.codigo, detalle: v.detalle });
    }
  }

  if (violaciones.length > 0) {
    detalle.push(...violaciones.map((v) => `${v.codigo}: ${v.detalle}`));
    return { estado: 'PLAN_VIOLATION', metricas, detalle, activosGuardados: antes.length };
  }

  // 4. Preservación.
  const gate = gateRegresion(antes, inventarioActivos(propuesta.html));
  if (gate.bloqueado) {
    detalle.push(...gate.bloqueos.map((b) => `preservación: ${b.detalle}`));
    return { estado: 'PRESERVATION_BLOCKED', metricas, detalle, activosGuardados: antes.length };
  }

  // 4.b Longitud: conservar las tablas no basta. Una intervención no puede
  // dejar intactos los activos protegidos y borrar media pieza de prosa.
  if (!nuevo) {
    const largo = gateLongitud(base.liveSnapshot.html, propuesta.html);
    if (largo.bloqueado) {
      detalle.push(`preservación: ${largo.motivo ?? 'el texto se recortó demasiado'}`);
      return { estado: 'PRESERVATION_BLOCKED', metricas, detalle, activosGuardados: antes.length };
    }
  }

  // 5. Escritura (una sola).
  let w: { ok: boolean; error?: string; postId?: number; link?: string };
  try {
    w = await ad.escribir(base.liveSnapshot.postId, propuesta.html, propuesta.meta);
  } catch (err) {
    detalle.push(`escritura bloqueada: ${(err as Error).message}`);
    return { estado: 'HUMAN_INTERVENTION_REQUIRED', metricas, detalle, activosGuardados: antes.length };
  }
  if (w.ok) metricas.escrituras += 1;
  if (!w.ok) {
    detalle.push(`escritura falló: ${w.error ?? 'sin detalle'}`);
    return { estado: 'WRITE_FAILED', metricas, detalle, activosGuardados: antes.length };
  }

  // 6. Postflight.
  metricas.lecturas += 1;
  const publicado = await ad.leer(base.liveSnapshot.slug);
  if (!publicado) {
    detalle.push('no se pudo releer tras escribir');
    return { estado: 'POSTFLIGHT_FAILED', metricas, detalle, activosGuardados: antes.length };
  }
  const errores = postflight({
    esperado: { slug: base.liveSnapshot.slug, title: propuesta.title, html: propuesta.html },
    publicado,
    antes,
    nuevos: nuevo,
  });
  if (errores.length === 0) {
    metricas.notificaciones += 1;
    await ad.notificar(`POSTFLIGHT_PASS · ${publicado.url || base.liveSnapshot.slug}`);
    // El id de una entrada recién creada solo lo conoce la escritura: el BEFORE
    // no existía. Sin esto, el ciclo publicaba y no sabía qué había publicado.
    const creado = w.postId ?? publicado.postId;
    return {
      estado: 'POSTFLIGHT_PASS',
      metricas,
      detalle,
      activosGuardados: antes.length,
      ...(creado ? { postId: creado } : {}),
      ...(w.link ?? publicado.url ? { link: w.link ?? publicado.url } : {}),
      ...(publicado.status ? { estadoWp: publicado.status } : {}),
    };
  }

  detalle.push(...errores);
  detalle.push('POSTFLIGHT_FAILED');

  // 7. Concurrencia: no restaurar sobre el trabajo de otro.
  metricas.lecturas += 1;
  const tras = await ad.leer(base.liveSnapshot.slug);
  if (tras && tras.modifiedGmt !== publicado.modifiedGmt && tras.html !== publicado.html && tras.html !== propuesta.html) {
    detalle.push('CONCURRENT_MODIFICATION: no se restaura');
    return { estado: 'HUMAN_INTERVENTION_REQUIRED', metricas, detalle, activosGuardados: antes.length };
  }

  // 8. Restauración (solo si había algo antes).
  if (nuevo) {
    if (ad.aBorrador && ad.autorizaBorrador) {
      const r = await ad.aBorrador(publicado.postId);
      if (r.ok) metricas.escrituras += 1;
      if (!r.ok) return { estado: 'HUMAN_INTERVENTION_REQUIRED', metricas, detalle: [...detalle, 'no se pudo pasar a borrador'], activosGuardados: antes.length };
      return { estado: 'RESTORE_PASS', metricas, detalle: [...detalle, 'post nuevo en borrador'], activosGuardados: 0 };
    }
    return { estado: 'HUMAN_INTERVENTION_REQUIRED', metricas, detalle: [...detalle, 'post nuevo fallido sin autorización para pasar a borrador'], activosGuardados: 0 };
  }

  detalle.push('RESTORE_STARTED');
  const rr = await ad.restaurar(base.liveSnapshot);
  if (rr.ok) metricas.escrituras += 1;
  if (!rr.ok) {
    metricas.restauraciones += 1;
    return { estado: 'RESTORE_FAILED', metricas, detalle: [...detalle, `restauración falló: ${rr.error ?? ''}`], activosGuardados: antes.length };
  }
  metricas.restauraciones += 1;
  metricas.lecturas += 1;
  const verificado = await ad.leer(base.liveSnapshot.slug);
  const okRestore =
    verificado !== null &&
    verificado.html === base.liveSnapshot.html &&
    verificado.slug === base.liveSnapshot.slug &&
    (verificado.title || '') === (base.liveSnapshot.title || '');
  return {
    estado: okRestore ? 'RESTORE_PASS' : 'RESTORE_FAILED',
    metricas,
    detalle: [...detalle, okRestore ? 'restauración verificada' : 'la restauración no coincide con BEFORE'],
    activosGuardados: antes.length,
  };
}
