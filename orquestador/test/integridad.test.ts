import { test } from 'node:test';
import assert from 'node:assert/strict';

import { revisarHtml } from '../src/drafts/integridad.ts';

const relleno = 'Este párrafo existe para que el contenido supere el mínimo de longitud que el validador usa para distinguir un artículo completo de uno cortado por el modelo. ';
const cuerpo = (extra: string) => `<div class="ie-num"><p>${relleno.repeat(3)}</p><table><tr><td>a</td></tr></table>${extra}</div>`;

test('un artículo bien cerrado pasa', () => {
  const r = revisarHtml(cuerpo('<p>Más texto.</p>'));
  assert.equal(r.ok, true, r.problemas.join(' | '));
});

test('un div sin cerrar se detecta', () => {
  const r = revisarHtml(cuerpo('<p>Más texto.</p>').replace(/<\/div>$/, ''));
  assert.equal(r.ok, false);
  assert.ok(r.problemas.some((p) => /div/.test(p)));
});

test('un html cortado a mitad de etiqueta se detecta', () => {
  const r = revisarHtml(`${cuerpo('')}<p>texto que se corta <str`);
  assert.equal(r.ok, false);
  assert.ok(r.problemas.some((p) => /termina dentro de una etiqueta/.test(p)));
});

test('los valores vacíos del modelo no llegan al sitio', () => {
  const r = revisarHtml(cuerpo('<p>El plazo es undefined días.</p>'));
  assert.equal(r.ok, false);
  assert.ok(r.problemas.some((p) => /valores vacíos/.test(p)));
});

test('un contenido demasiado corto se trata como cortado', () => {
  const r = revisarHtml('<p>Hola</p>');
  assert.equal(r.ok, false);
});
