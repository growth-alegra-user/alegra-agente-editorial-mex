/**
 * Ruta ÚNICA de escritura del ciclo.
 *
 * crearEntrada/actualizarEntrada ya no se llaman desde ciclo.ts: todo pasa por
 * aquí, y aquí no hay retorno sin postflight.
 */

import { crearEntrada, actualizarEntrada } from '../drafts/publicar.ts';
import type { WpConfig } from '../connectors/wordpress.ts';
import { fetchLivePost } from '../drafts/intervene.ts';
import { escribirConGarantias, construirEditingBase, type Adaptadores, type EditingBase, type Estado, type Metricas, type Snapshot } from './escritura.ts';
import type { PlanEdicion } from '../drafts/planEdicion.ts';

export type ResultadoPublicacion = {
  ok: boolean;
  estado: Estado;
  modo: 'nuevo' | 'intervencion';
  postId?: number;
  link?: string;
  error?: string;
  metricas: Metricas;
  detalle: string[];
  /** Estado real en WordPress tras el postflight: `publish` o `draft`. */
  estadoWp?: string;
};

export type EscenarioSimulado = 'ok' | 'postflight_fail' | 'plan_violation';

const aSnapshot = (v: Awaited<ReturnType<typeof fetchLivePost>>, slug: string): Snapshot => ({
  postId: v?.id ?? 0,
  url: v?.link ?? '',
  slug: v?.slug ?? slug,
  status: v?.status ?? 'publish',
  title: v?.title ?? '',
  html: v?.content ?? '',
  modifiedGmt: v?.modified ?? '',
});

/** Adaptadores reales: los únicos que tocan WordPress. */
function adaptadoresReales(e: {
  wpCfg: WpConfig;
  slug: string;
  postTypes: string[];
  modo: 'nuevo' | 'intervencion';
  campos: Record<string, unknown>;
  sinContenido?: boolean;
  notificar: (t: string) => Promise<void>;
}): Adaptadores {
  return {
    async leer(slug) {
      // Se leen también borradores: el postflight tiene que poder verificar lo
      // que se acaba de escribir cuando el destino es un borrador (modo prudente).
      return aSnapshot(
        await fetchLivePost(e.wpCfg, slug, e.postTypes, ['publish', 'draft', 'pending', 'future']),
        slug,
      );
    },
    async escribir(postId, html, meta) {
      const campos = { ...e.campos, ...(e.sinContenido ? {} : { html }), ...(meta?.title ? { metaTitulo: meta.title } : {}) };
      const r = e.modo === 'nuevo' ? await crearEntrada(e.wpCfg, campos as never) : await actualizarEntrada(e.wpCfg, postId, campos as never);
      return r.ok
        ? { ok: true, ...(r.postId ? { postId: r.postId } : {}), ...(r.link ? { link: r.link } : {}) }
        : { ok: false, ...(r.error ? { error: r.error } : {}) };
    },
    async restaurar(snap) {
      // Se devuelve el contenido Y el estado original: restaurar un borrador
      // como `publish` publicaba justo lo que el postflight había rechazado.
      const estado = snap.status === 'publish' ? 'publish' : 'draft';
      const r = await actualizarEntrada(e.wpCfg, snap.postId, { titulo: snap.title, html: snap.html, estado } as never);
      return r.ok ? { ok: true } : { ok: false, ...(r.error ? { error: r.error } : {}) };
    },
    async aBorrador(postId) {
      // `estado: 'draft'` explícito: `actualizarEntrada` lo respeta desde el
      // arreglo del 30-11 (antes forzaba `publish` y este paso publicaba).
      const r = await actualizarEntrada(e.wpCfg, postId, { estado: 'draft' } as never);
      return r.ok ? { ok: true } : { ok: false, ...(r.error ? { error: r.error } : {}) };
    },
    notificar: e.notificar,
    autorizaBorrador: true,
  };
}

/** Adaptadores de prueba: cuentan llamadas y no tocan WordPress. */
export function adaptadoresSimulados(e: {
  escenario: EscenarioSimulado;
  antes: Snapshot;
  html: string;
  titulo: string;
}): { ad: Adaptadores; cuenta: Metricas & { borradores: number }; estado: { html: string; title: string; modifiedGmt: string; slug: string } } {
  const estadoSim = { html: e.antes.html, title: e.antes.title, modifiedGmt: e.antes.modifiedGmt, slug: e.antes.slug, postId: e.antes.postId };
  const cuenta = { lecturas: 0, escrituras: 0, restauraciones: 0, notificaciones: 0, borradores: 0 };
  const ad: Adaptadores = {
    async leer() {
      cuenta.lecturas += 1;
      return { ...e.antes, postId: estadoSim.postId, html: estadoSim.html, title: estadoSim.title, modifiedGmt: estadoSim.modifiedGmt, slug: estadoSim.slug };
    },
    async escribir() {
      cuenta.escrituras += 1;
      if (estadoSim.postId === 0) estadoSim.postId = 240001;
      estadoSim.html = e.escenario === 'postflight_fail' ? '<p>lorem placeholder</p>' : e.html;
      estadoSim.title = e.titulo;
      estadoSim.modifiedGmt = `${e.antes.modifiedGmt}-escrito`;
      return { ok: true };
    },
    async restaurar(snap) {
      cuenta.restauraciones += 1;
      estadoSim.html = snap.html;
      estadoSim.title = snap.title;
      estadoSim.modifiedGmt = `${snap.modifiedGmt}-restaurado`;
      return { ok: true };
    },
    async aBorrador() {
      cuenta.borradores += 1;
      return { ok: true };
    },
    async notificar() {
      cuenta.notificaciones += 1;
    },
    autorizaBorrador: true,
  };
  return { ad, cuenta, estado: estadoSim };
}

/**
 * Escritura del ciclo. Sin postflight no hay éxito y no hay notificación.
 */
export async function escribirPublicacion(e: {
  wpCfg?: WpConfig;
  slug: string;
  postTypes: string[];
  modo: 'nuevo' | 'intervencion';
  live?: Snapshot | null;
  html: string;
  titulo: string;
  meta?: Snapshot['meta'];
  campos: Record<string, unknown>;
  plan?: PlanEdicion;
  /**
   * No reenviar el contenido: solo título, extracto y metadatos. Se usa en la
   * intervención mínima (una hipótesis de CTR no toca el cuerpo).
   */
  sinContenido?: boolean;
  recuperacion?: Parameters<typeof construirEditingBase>[0]['recovery'];
  notificar: (t: string) => Promise<void>;
  simular?: { escenario: EscenarioSimulado; antes: Snapshot };
}): Promise<ResultadoPublicacion> {
  const antes: Snapshot = e.live ?? e.simular?.antes ?? {
    postId: 0, url: '', slug: e.slug, status: 'publish', title: '', html: '', modifiedGmt: '',
  };

  const baseR = construirEditingBase({ live: antes, ...(e.recuperacion ? { recovery: e.recuperacion } : {}) });
  if (!baseR.ok) {
    return { ok: false, estado: baseR.estado, modo: e.modo, error: baseR.motivo, metricas: { lecturas: 0, escrituras: 0, restauraciones: 0, notificaciones: 0 }, detalle: [baseR.motivo] };
  }
  const base: EditingBase = baseR.base;

  const sim = e.simular;
  const ad = sim
    ? null
    : adaptadoresReales({ wpCfg: e.wpCfg as WpConfig, slug: e.slug, postTypes: e.postTypes, modo: e.modo, campos: e.campos, sinContenido: e.sinContenido ?? false, notificar: e.notificar });
  const fake = sim ? adaptadoresSimulados({ escenario: sim.escenario, antes: sim.antes, html: e.html, titulo: e.titulo }) : null;

  const r = await escribirConGarantias({
    base,
    propuesta: { html: e.html, title: e.titulo, ...(e.meta ? { meta: e.meta } : {}) },
    ...(e.plan ? { plan: e.plan } : {}),
    ad: fake ? fake.ad : (ad as Adaptadores),
    nuevo: e.modo === 'nuevo' && antes.postId === 0,
  });

  const ok = r.estado === 'POSTFLIGHT_PASS';
  const postIdFinal = r.postId ?? antes.postId;
  const linkFinal = r.link ?? antes.url;
  return {
    ok,
    estado: r.estado,
    modo: e.modo,
    ...(postIdFinal ? { postId: postIdFinal } : {}),
    ...(ok && linkFinal ? { link: linkFinal } : {}),
    ...(ok && r.estadoWp ? { estadoWp: r.estadoWp } : {}),
    ...(ok ? {} : { error: `${r.estado}: ${r.detalle[0] ?? 'sin detalle'}` }),
    metricas: r.metricas,
    detalle: r.detalle,
  };
}
