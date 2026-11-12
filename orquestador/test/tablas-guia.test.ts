import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizarTablas } from '../src/drafts/paseFormato.ts';

const TABLA = `<p>Antes</p>
<table><thead><tr><th>Tipo</th><th>Plazo</th></tr></thead>
<tbody><tr><th>Persona física</th><td>30 días</td></tr></tbody></table>
<p>Después</p>`;

test('la tabla del redactor se envuelve con scroll y recibe scope', () => {
  const salida = normalizarTablas(TABLA);
  assert.match(salida, /<figure style="margin:26px 0;overflow-x:auto;">/);
  assert.match(salida, /<th scope="col">Tipo<\/th>/);
  assert.match(salida, /<th scope="row">Persona física<\/th>/);
  assert.match(salida, /min-width:680px/);
  // El texto de alrededor no se toca.
  assert.match(salida, /^<p>Antes<\/p>/);
  assert.match(salida, /<p>Después<\/p>$/);
});

test('normalizar dos veces no cambia nada', () => {
  const una = normalizarTablas(TABLA);
  const dos = normalizarTablas(una);
  assert.equal(dos, una, 'el pase tiene que ser idempotente');
});

test('una tabla ya envuelta no se envuelve otra vez', () => {
  const ya = `<figure style="margin:26px 0;overflow-x:auto;">\n<table><tr><th scope="col">A</th></tr></table>\n</figure>`;
  const salida = normalizarTablas(ya);
  assert.equal(salida.match(/<figure/g)?.length, 1);
});

test('sin tablas el HTML sale intacto', () => {
  const html = '<h2>Título</h2><ul><li>uno</li><li>dos</li></ul>';
  assert.equal(normalizarTablas(html), html);
});
