/**
 * Cuerpo que se envía a WordPress.
 *
 * Dos invariantes que cuestan caro si se rompen:
 *  - sin `html` no se manda `content`: un cambio de título y meta no puede
 *    reenviar el cuerpo (WordPress lo re-serializa y cambia los bloques que el
 *    plan pide conservar);
 *  - en una actualización no se manda `slug`: la URL publicada no cambia nunca.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cuerpo } from '../src/drafts/publicar.ts';

const base = { titulo: 'Un título', extracto: 'Un extracto' };

test('sin html no se envía content: el cuerpo de la entrada no se toca', () => {
  const b = cuerpo({ ...base }, false, false);
  assert.equal('content' in b, false);
  assert.equal(b.title, 'Un título');
  assert.equal(b.excerpt, 'Un extracto');
});

test('con html se envía content tal cual', () => {
  const b = cuerpo({ ...base, html: '<p>hola</p>' }, false, false);
  assert.equal(b.content, '<p>hola</p>');
});

test('una actualización nunca envía slug', () => {
  const b = cuerpo({ ...base, html: '<p>x</p>', slug: 'otro-slug' }, true, false);
  assert.equal('slug' in b, false);
  assert.equal(b.status, 'publish');
});

test('al crear sí se envía el slug y el estado pedido', () => {
  const b = cuerpo({ ...base, html: '<p>x</p>', slug: 'nuevo-slug', estado: 'draft' }, true, true);
  assert.equal(b.slug, 'nuevo-slug');
  assert.equal(b.status, 'draft');
});
