/**
 * El postflight no puede confundir el español con un marcador pendiente.
 *
 * Caso real (24-11-2026): la intervención de «rif de emprendedores» en Venezuela
 * se revirtió con «quedó un placeholder en el contenido». La causa no era el
 * contenido: el control buscaba /TODO/i y cualquier artículo que dijera «todo»
 * lo activaba. Se restauraba la entrada y la corrida se perdía.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { verificarPostflight } from '../src/drafts/postflight.ts';

const entrada = (html: string, title = 'Título suficientemente largo para pasar') => ({
  antes: { html, slug: 'rif-de-emprendedores', title },
  propuesta: { html, slug: 'rif-de-emprendedores', title },
  publicado: { html, slug: 'rif-de-emprendedores', title },
});

test('un artículo que dice «todo» pasa el postflight', () => {
  const html = '<h2>Requisitos</h2><p>Todo emprendedor debe inscribirse y cumplir todos los pasos.</p><p>Antes de todo, revisa tu RIF.</p>';
  const r = verificarPostflight(entrada(html));
  assert.equal(r.errores.includes('quedó un placeholder en el contenido'), false, `falló con: ${r.errores.join(' | ')}`);
});

test('un marcador real sí se detecta', () => {
  for (const html of [
    '<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>',
    '<p>Falta redactar esta sección. TODO: completar el checklist</p>',
    '<p>Texto con marcador {{pendiente_fuente}} sin resolver.</p>',
    '<p>Aquí va un placeholder del párrafo.</p>',
  ]) {
    const r = verificarPostflight(entrada(html));
    assert.ok(
      r.errores.includes('quedó un placeholder en el contenido'),
      `no detectó el marcador en: ${html}`,
    );
  }
});

test('un formulario incrustado con el atributo placeholder no bloquea la publicación', () => {
  const html = '<p>Todo listo para declarar.</p><input placeholder="Tu RIF" type="text" /><p>Continúa con el paso 2.</p>';
  const r = verificarPostflight(entrada(html));
  assert.equal(r.errores.includes('quedó un placeholder en el contenido'), false);
});
