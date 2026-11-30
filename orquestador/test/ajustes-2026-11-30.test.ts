/**
 * Regresiones del ajuste del 30-11-2026 (auditoría de arquitectura).
 *
 * Cubren cinco cosas que estaban mal y que un cambio futuro puede volver a
 * romper sin que ninguna otra prueba lo note:
 *   1. el postflight confundía la palabra española «todo» con un marcador;
 *   2. `aBorrador` publicaba en vez de archivar;
 *   3. un borrador recién escrito no se podía verificar (postflight ciego);
 *   4. una intervención podía recortar media pieza sin que nada lo impidiera;
 *   5. el aviso anunciaba «publicado» sin leer el estado que devolvió WordPress.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { escribirConGarantias, type Adaptadores, type Snapshot } from '../src/pipeline/escritura.ts';
import { gateLongitud, palabrasVisibles } from '../src/drafts/preservacion.ts';
import { cuerpo } from '../src/drafts/publicar.ts';

/** HTML válido de N palabras de prosa, con la tabla que el gate protege. */
const articulo = (palabras: number): string => {
  const frases: string[] = [];
  let i = 0;
  while (palabrasVisibles(frases.join(' ')) < palabras) {
    i += 1;
    frases.push(`Frase número ${i} sobre el trámite fiscal del mercado y su plazo vigente.`);
  }
  return [
    '<h1>Cómo presentar la declaración</h1>',
    `<p>${frases.join(' ')}</p>`,
    '<table><tr><th>Plazo</th><th>Fecha</th></tr><tr><td>Declaración</td><td>31 de enero</td></tr></table>',
    '<p>Fuente: <a href="https://dgi.mef.gob.pa/servicios">DGI</a></p>',
  ].join('\n');
};

const base = (p: Partial<Snapshot> = {}): Snapshot => ({
  postId: 230001,
  url: 'https://blog.alegra.com/panama/declaracion/',
  slug: 'declaracion',
  status: 'publish',
  title: 'Cómo presentar la declaración de renta en Panamá',
  html: articulo(900),
  modifiedGmt: '2026-11-20T10:00:00',
  ...p,
});

/** Adaptador mínimo: guarda lo que se escribe y devuelve el estado indicado. */
function falso(e: { inicial: Snapshot; estadoTrasEscribir?: string }) {
  const estado = { ...e.inicial, status: e.inicial.status };
  const borradores: number[] = [];
  const ad: Adaptadores = {
    async leer() {
      return { ...estado };
    },
    async escribir(_id, html) {
      estado.html = html;
      estado.modifiedGmt = `${estado.modifiedGmt}-escrito`;
      if (!estado.postId) estado.postId = 240001; // como WordPress al crear
      if (e.estadoTrasEscribir) estado.status = e.estadoTrasEscribir;
      return { ok: true, postId: estado.postId };
    },
    async restaurar(snap) {
      estado.html = snap.html;
      return { ok: true };
    },
    async aBorrador(postId) {
      borradores.push(postId);
      estado.status = 'draft';
      return { ok: true };
    },
    async notificar() {},
    autorizaBorrador: true,
  };
  return { ad, estado, borradores };
}

// ── 1. El postflight no confunde «todo:» con un marcador ────────────────────
test('un artículo que dice «todo: revisa el plazo» pasa el postflight', async () => {
  const antes = base();
  const propuesta = antes.html.replace('</h1>', '</h1>\n<p>Todo: revisa el plazo antes de enviar.</p>');
  const f = falso({ inicial: antes });
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: antes },
    propuesta: { html: propuesta, title: antes.title },
    ad: f.ad,
  });
  assert.equal(r.estado, 'POSTFLIGHT_PASS');
});

test('un «lorem ipsum» real sí bloquea y restaura', async () => {
  const antes = base();
  const f = falso({ inicial: antes });
  // El adaptador devuelve el contenido con el marcador: simula que WordPress guardó otra cosa.
  const ad: Adaptadores = {
    ...f.ad,
    async leer() {
      return { ...antes, html: `${antes.html}<p>lorem ipsum dolor sit amet</p>` };
    },
  };
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: antes },
    propuesta: { html: antes.html, title: antes.title },
    ad,
  });
  assert.notEqual(r.estado, 'POSTFLIGHT_PASS');
  assert.ok(r.detalle.some((d) => /placeholder/.test(d)), r.detalle.join(' | '));
});

// ── 2 y 5. Estado real de WordPress ────────────────────────────────────────
test('el resultado informa el estado que quedó en WordPress (borrador)', async () => {
  const antes = base({ postId: 0, html: '', status: 'publish' });
  const f = falso({ inicial: antes, estadoTrasEscribir: 'draft' });
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: antes },
    propuesta: { html: articulo(900), title: 'Cómo presentar la declaración de renta' },
    ad: f.ad,
    nuevo: true,
  });
  assert.equal(r.estado, 'POSTFLIGHT_PASS');
  assert.equal(r.estadoWp, 'draft', 'el aviso tiene que leer el estado real, no suponer publish');
});

test('un post nuevo que falla el postflight pide borrador (no lo deja vivo)', async () => {
  const antes = base({ postId: 0, html: '', status: 'publish' });
  const f = falso({ inicial: antes });
  const ad: Adaptadores = {
    ...f.ad,
    async leer(slug) {
      return { ...antes, slug, status: 'publish', html: '<p>corto</p>' };
    },
  };
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: antes },
    propuesta: { html: articulo(900), title: 'Título suficientemente largo' },
    ad,
    nuevo: true,
  });
  assert.notEqual(r.estado, 'POSTFLIGHT_PASS');
  assert.deepEqual(f.borradores, [antes.postId], 'el paso de emergencia tiene que archivar');
});

// ── 4. Un refresh no puede recortar ────────────────────────────────────────
test('gateLongitud bloquea un recorte de más del 25 %', () => {
  const largo = gateLongitud(articulo(900), articulo(400));
  assert.equal(largo.bloqueado, true);
  assert.ok((largo.motivo ?? '').includes(String(largo.antes)), largo.motivo);
  assert.ok(largo.antes > largo.despues);
});

test('gateLongitud permite crecer y no juzga piezas cortas', () => {
  assert.equal(gateLongitud(articulo(300), articulo(400)).bloqueado, false);
  assert.equal(gateLongitud('<p>corto</p>', '<p>x</p>').bloqueado, false);
});

test('escribirConGarantias no deja publicar un artículo recortado a la mitad', async () => {
  const antes = base();
  const f = falso({ inicial: antes });
  const r = await escribirConGarantias({
    base: { mode: 'LIVE_OPTIMIZATION', liveSnapshot: antes },
    propuesta: { html: articulo(400), title: antes.title },
    ad: f.ad,
  });
  assert.equal(r.estado, 'PRESERVATION_BLOCKED');
  assert.equal(f.estado.html, antes.html, 'no se escribe nada');
});

// ── 3. El update respeta el estado y nunca lleva slug ──────────────────────
test('el cuerpo de una actualización lleva el estado pedido y jamás un slug', () => {
  const b = cuerpo(
    { titulo: 'Título de la entrada nueva', extracto: 'extracto', estado: 'draft' },
    true,
    false,
  );
  assert.equal(b.status, 'draft');
  assert.ok(!('slug' in b), 'una actualización no puede cambiar la URL');
});

test('crear sí manda slug y por defecto publica', () => {
  const b = cuerpo({ titulo: 'Título de la entrada nueva', extracto: 'x', slug: 'nueva-url' }, true, true);
  assert.equal(b.slug, 'nueva-url');
  assert.equal(b.status, 'publish');
});
