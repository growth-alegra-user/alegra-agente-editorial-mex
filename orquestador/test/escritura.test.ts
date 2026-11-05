/** Integración del núcleo de escritura con adaptadores falsos. Cero WordPress. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirEditingBase, escribirConGarantias, activosARecuperar, type Adaptadores, type Snapshot } from '../src/pipeline/escritura.ts';
import { construirPlanEdicion } from '../src/drafts/planEdicion.ts';
import { inventarioActivos } from '../src/drafts/preservacion.ts';

const rico = [
  '<h1>Validar factura electrónica en Panamá</h1>',
  '<p>El CUFE es el código único de la factura electrónica y permite verificarla ante la DGI. Aplica a los contribuyentes obligados a facturar.</p>',
  '<table><tr><th>Dato</th><th>CUFE</th><th>CAFE</th></tr><tr><td>Uso</td><td>identifica</td><td>autoriza</td></tr></table>',
  '<div class="prevalidador"><input/><button>Validar</button></div>',
  '<p>Fuente: <a href="https://dgi.mef.gob.pa/servicios">DGI</a></p>',
  '<ol><li>Entra al portal</li><li>Copia el CUFE</li><li>Verifica</li></ol>',
  '<h2>Preguntas frecuentes</h2><h3>¿Caduca?</h3><p>No caduca.</p>',
  '<a href="https://blog.alegra.com/panama/factura-electronica/">interna</a>',
  '<a href="https://blog.alegra.com/panama/dgi/">interna dos</a>',
].join('\n');

const mejorado = `${rico}\n<p>Vigencia 2026: el plazo de validación es de 24 horas.</p>`;
const generico = '<h1>Validar factura</h1><p>El CUFE es importante para tu empresa y debes validarlo siempre en el portal.</p>';

const snap = (p: Partial<Snapshot> = {}): Snapshot => ({
  postId: 228814,
  url: 'https://blog.alegra.com/panama/validar-factura-electronica-en-panama/',
  slug: 'validar-factura-electronica-en-panama',
  status: 'publish',
  title: 'Validar factura electrónica en Panamá paso a paso',
  html: rico,
  modifiedGmt: '2026-11-03T10:00:00',
  ...p,
});

type Falso = {
  ad: Adaptadores;
  cuenta: { lecturas: number; escrituras: number; restauraciones: number; borradores: number; notificaciones: number };
  estado: { html: string; modifiedGmt: string; title: string; slug: string };
};

function falso(e: { inicial?: Snapshot; escribe?: (html: string) => Snapshot | null | Promise<Snapshot | null>; fallaRestaurar?: boolean } = {}): Falso {
  const base = e.inicial ?? snap();
  const estado = { html: base.html, modifiedGmt: base.modifiedGmt, title: base.title, slug: base.slug, postId: base.postId };
  const cuenta = { lecturas: 0, escrituras: 0, restauraciones: 0, borradores: 0, notificaciones: 0 };

  const ad: Adaptadores = {
    async leer() {
      cuenta.lecturas += 1;
      return snap({ html: estado.html, modifiedGmt: estado.modifiedGmt, title: estado.title, slug: estado.slug, postId: estado.postId });
    },
    async escribir(_id, html) {
      cuenta.escrituras += 1;
      const r = e.escribe ? await e.escribe(html) : null;
      if (r === null) return { ok: false, error: 'escritura simulada rechazada' };
      estado.html = r.html;
      estado.modifiedGmt = r.modifiedGmt;
      estado.title = r.title;
      estado.slug = r.slug;
      estado.postId = r.postId;
      // Como WordPress: la creación devuelve el id de la entrada nueva.
      return { ok: true, ...(r.postId ? { postId: r.postId } : {}), ...(r.url ? { link: r.url } : {}) };
    },
    async restaurar(s) {
      cuenta.restauraciones += 1;
      if (e.fallaRestaurar) return { ok: false, error: 'restauración simulada fallida' };
      estado.html = s.html;
      estado.modifiedGmt = `${s.modifiedGmt}-restored`;
      estado.title = s.title;
      estado.slug = s.slug;
      return { ok: true };
    },
    async aBorrador() {
      cuenta.borradores += 1;
      return { ok: true };
    },
    async notificar() {
      cuenta.notificaciones += 1;
    },
  };
  return { ad, cuenta, estado };
}

const escribir = async (html: string): Promise<Snapshot> => snap({ html, modifiedGmt: '2026-11-04T09:00:00' });

test('1. LIVE_OPTIMIZATION usa la entrada viva como BEFORE', () => {
  const b = construirEditingBase({ live: snap() });
  assert.equal(b.ok, true);
  if (b.ok) assert.equal(b.base.mode, 'LIVE_OPTIMIZATION');
});

test('2. REVISION_RECOVERY usa dos snapshots distintos', () => {
  const b = construirEditingBase({
    live: snap({ html: generico, postId: 228814 }),
    recovery: { snapshot: snap({ html: rico, postId: 228820 }), revisionId: 228820, approvedAssetIds: inventarioActivos(rico).map((a) => a.assetId), evidence: { approvedBy: 'Fernanda', approvedAt: '2026-11-04', reason: 'regresión publicada' } },
  });
  assert.equal(b.ok, true);
  if (b.ok && b.base.mode === 'REVISION_RECOVERY') {
    assert.notEqual(b.base.liveSnapshot.html, b.base.recoverySnapshot.html);
    assert.equal(b.base.recoveryRevisionId, 228820);
  }
});

test('3. una revisión histórica no se activa sola', () => {
  const b = construirEditingBase({ live: snap({ html: generico }) });
  assert.equal(b.ok, true);
  if (b.ok) assert.equal(b.base.mode, 'LIVE_OPTIMIZATION');
});

test('4. recuperación sin approvalEvidence se bloquea', () => {
  const b = construirEditingBase({ live: snap(), recovery: { snapshot: snap(), revisionId: 228820, approvedAssetIds: ['x'] } });
  assert.equal(b.ok, false);
  if (!b.ok) assert.equal(b.estado, 'RECOVERY_NOT_AUTHORIZED');
});

test('5. recuperar un activo no aprobado se bloquea', async () => {
  const ids = inventarioActivos(rico).map((a) => a.assetId);
  const tabla = inventarioActivos(rico).find((a) => a.tipo === 'TABLA')!;
  const b = construirEditingBase({
    live: snap({ html: generico }),
    recovery: { snapshot: snap({ html: rico }), revisionId: 228820, approvedAssetIds: ids.filter((i) => i !== tabla.assetId), evidence: { approvedBy: 'F', approvedAt: '2026-11-04', reason: 'r' } },
  });
  assert.equal(b.ok, true);
  if (!b.ok) return;
  const f = falso({ inicial: snap({ html: generico }), escribe: escribir });
  const r = await escribirConGarantias({ base: b.base, propuesta: { html: rico, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'PLAN_VIOLATION');
  assert.equal(f.cuenta.escrituras, 0);
});

test('6-7. el ciclo invoca validarPlanCumplido y PLAN_VIOLATION deja cero escrituras', async () => {
  const plan = construirPlanEdicion({ activos: inventarioActivos(rico), brechas: [] });
  const f = falso({ escribe: escribir });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: generico, title: snap().title }, plan, ad: f.ad });
  assert.equal(r.estado, 'PLAN_VIOLATION');
  assert.equal(f.cuenta.escrituras, 0);
  assert.equal(f.cuenta.notificaciones, 0);
  assert.ok(r.detalle.some((d) => d.includes('ASSET_REMOVAL_BLOCKED')));
});

test('8. gate de preservación fallido deja cero escrituras', async () => {
  const f = falso({ escribe: escribir });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: generico, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'PRESERVATION_BLOCKED');
  assert.equal(f.cuenta.escrituras, 0);
});

test('9. artículo nuevo ejecuta postflight y notifica después', async () => {
  const f = falso({ inicial: snap({ postId: 0, slug: 'nuevo-articulo', html: '<p>inicio</p>' }), escribe: async (h) => snap({ postId: 240000, slug: 'nuevo-articulo', html: h, modifiedGmt: '2026-11-04T10:00:00' }) });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap({ postId: 0, slug: 'nuevo-articulo', html: '<p>inicio</p>' }) }, propuesta: { html: mejorado, title: snap().title }, ad: f.ad, nuevo: true });
  assert.equal(r.estado, 'POSTFLIGHT_PASS');
  assert.equal(f.cuenta.lecturas, 2);
  assert.equal(f.cuenta.notificaciones, 1);
});

test('10. optimización ejecuta postflight', async () => {
  const f = falso({ escribe: escribir });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: mejorado, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'POSTFLIGHT_PASS');
  assert.equal(f.cuenta.escrituras, 1);
  assert.equal(f.cuenta.notificaciones, 1);
});

test('11. recuperación aprobada ejecuta postflight y recupera los activos', async () => {
  const ids = inventarioActivos(rico).map((a) => a.assetId);
  const b = construirEditingBase({ live: snap({ html: generico }), recovery: { snapshot: snap({ html: rico }), revisionId: 228820, approvedAssetIds: ids, evidence: { approvedBy: 'F', approvedAt: '2026-11-04', reason: 'regresión' } } });
  assert.equal(b.ok, true);
  if (!b.ok) return;
  assert.equal(activosARecuperar(b.base).length > 0, true);
  const f = falso({ inicial: snap({ html: generico }), escribe: escribir });
  const r = await escribirConGarantias({ base: b.base, propuesta: { html: rico, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'POSTFLIGHT_PASS');
});

test('12. sin PASS no hay notificación', async () => {
  const f = falso({ escribe: async (h) => snap({ html: h.replace('CUFE', 'CUFEX'), modifiedGmt: '2026-11-04T09:00:00' }) });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: generico, title: snap().title }, ad: f.ad });
  assert.notEqual(r.estado, 'POSTFLIGHT_PASS');
  assert.equal(f.cuenta.notificaciones, 0);
});

test('13-14. postflight fallido inicia restauración y la verifica', async () => {
  const f = falso({ escribe: async () => snap({ html: '<p>placeholder TODO: pendiente</p>', modifiedGmt: '2026-11-04T09:00:00' }) });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: mejorado, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'RESTORE_PASS');
  assert.equal(f.cuenta.restauraciones, 1);
  assert.ok(r.detalle.some((d) => d.includes('restauración verificada')));
  assert.equal(f.estado.html, rico);
});

test('15. restauración fallida exige intervención humana', async () => {
  const f = falso({ escribe: async () => snap({ html: '<p>placeholder</p>', modifiedGmt: '2026-11-04T09:00:00' }), fallaRestaurar: true });
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: mejorado, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'RESTORE_FAILED');
  assert.equal(f.cuenta.notificaciones, 0);
});

test('16. concurrencia impide escribir y restaurar', async () => {
  const f = falso();
  f.estado.modifiedGmt = '2026-11-04T11:11:11';
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: mejorado, title: snap().title }, ad: f.ad });
  assert.equal(r.estado, 'CONCURRENT_MODIFICATION');
  assert.equal(f.cuenta.escrituras, 0);
  assert.equal(f.cuenta.restauraciones, 0);
});

test('17. artículo nuevo fallido no se elimina: pasa a borrador o pide humano', async () => {
  const f = falso({ inicial: snap({ postId: 0, slug: 'nuevo', html: '<p>inicio</p>' }), escribe: async () => snap({ html: '<p>placeholder TODO</p>', modifiedGmt: '2026-11-04T09:00:00' }) });
  const sinPermiso = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap({ postId: 0, slug: 'nuevo', html: '<p>inicio</p>' }) }, propuesta: { html: mejorado, title: snap().title }, ad: f.ad, nuevo: true });
  assert.equal(sinPermiso.estado, 'HUMAN_INTERVENTION_REQUIRED');
  assert.equal(f.cuenta.borradores, 0);

  const f2 = falso({ inicial: snap({ postId: 0, slug: 'nuevo', html: '<p>inicio</p>' }), escribe: async () => snap({ html: '<p>placeholder TODO</p>', modifiedGmt: '2026-11-04T09:00:00' }) });
  const conPermiso = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap({ postId: 0, slug: 'nuevo', html: '<p>inicio</p>' }) }, propuesta: { html: mejorado, title: snap().title }, ad: { ...f2.ad, autorizaBorrador: true }, nuevo: true });
  assert.equal(conPermiso.estado, 'RESTORE_PASS');
  assert.equal(f2.cuenta.borradores, 1);
});

test('18. SAD bloqueado por el adaptador: cero escrituras exitosas', async () => {
  const f = falso();
  const ad: Adaptadores = { ...f.ad, escribir: async () => { throw new Error('SAD_WRITE_BLOCKED'); } };
  const r = await escribirConGarantias({ base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap() }, propuesta: { html: mejorado, title: snap().title }, ad });
  assert.equal(r.estado, 'HUMAN_INTERVENTION_REQUIRED');
  assert.equal(f.cuenta.escrituras, 0);
  assert.equal(f.cuenta.notificaciones, 0);
});

test('una entrada NUEVA no pasa si la escritura se comió un activo de la propuesta', async () => {
  // Antes no había BEFORE, así que el postflight no miraba nada: WordPress podía
  // descartar la tabla de precios de un artículo nuevo y se daba por bueno.
  const propuesta = rico.replace('<h1>Validar factura electrónica en Panamá</h1>', '<h1>Guía nueva</h1>');
  const sinTabla = propuesta.replace(/<table[\s\S]*?<\/table>/, '');
  const f = falso({ inicial: snap({ html: '', postId: 0, slug: 'guia-nueva' }), escribe: () => snap({ html: sinTabla, postId: 999, slug: 'guia-nueva', title: 'Guía nueva de facturación' }) });
  const ad: Adaptadores = { ...f.ad, autorizaBorrador: true };
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap({ html: '', postId: 0, slug: 'guia-nueva', title: 'Guía nueva' }) },
    propuesta: { html: propuesta, title: 'Guía nueva de facturación' },
    ad,
    nuevo: true,
  });
  assert.notEqual(r.estado, 'POSTFLIGHT_PASS');
  assert.ok(r.detalle.some((d) => /no conservó tabla/i.test(d)), r.detalle.join(' | '));
  assert.equal(f.cuenta.borradores, 1, 'el post nuevo fallido se pasa a borrador');
});

test('una entrada NUEVA que conserva todo pasa el postflight', async () => {
  const propuesta = rico.replace('<h1>Validar factura electrónica en Panamá</h1>', '<h1>Guía nueva</h1>');
  const f = falso({ inicial: snap({ html: '', postId: 0, slug: 'guia-nueva' }), escribe: () => snap({ html: propuesta, postId: 999, slug: 'guia-nueva', title: 'Guía nueva de facturación' }) });
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: snap({ html: '', postId: 0, slug: 'guia-nueva', title: 'Guía nueva' }) },
    propuesta: { html: propuesta, title: 'Guía nueva de facturación' },
    ad: f.ad,
    nuevo: true,
  });
  assert.equal(r.estado, 'POSTFLIGHT_PASS', r.detalle.join(' | '));
  // El id de la entrada nueva no existe en el BEFORE: lo aporta leer después de
  // escribir. Sin él, el ciclo publicaba y registraba `id undefined`.
  assert.equal(r.postId, 999);
});
