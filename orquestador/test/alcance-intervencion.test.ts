/**
 * Cuánto se toca el artículo lo decide la hipótesis, no el verbo.
 *
 * Panamá, 6-nov: «reescribir el title y la meta descripción de esta URL» entraba
 * en STRUCTURAL por la palabra «reescribir», el camino rehízo el artículo entero
 * y el plan de edición bloqueó la escritura con 12 bloques fuera de sitio.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { alcanceDeIntervencion } from '../src/drafts/alcance.ts';

test('«reescribir el title y la meta» es MINIMAL: el cuerpo no se toca', () => {
  assert.equal(alcanceDeIntervencion('reescribir el title y la meta descripción de esta URL'), 'MINIMAL');
  assert.equal(alcanceDeIntervencion('reescribir el title y la meta descripción de esta URL para la consulta «itbms»'), 'MINIMAL');
  assert.equal(alcanceDeIntervencion('title y meta descripción de esta URL'), 'MINIMAL');
});

test('rehacer el artículo de verdad sigue siendo estructural', () => {
  assert.equal(alcanceDeIntervencion('reescribir el artículo completo con datos 2026'), 'STRUCTURAL');
  assert.equal(alcanceDeIntervencion('reescritura completa del contenido'), 'STRUCTURAL');
  assert.equal(alcanceDeIntervencion('añadir una tabla comparativa de precios'), 'STRUCTURAL');
});

test('una sección concreta es SECTION', () => {
  assert.equal(alcanceDeIntervencion('actualizar la sección de precios'), 'SECTION');
  assert.equal(alcanceDeIntervencion('ampliar el apartado de requisitos'), 'SECTION');
});

test('sin declaración no se reescribe por sorpresa', () => {
  assert.equal(alcanceDeIntervencion(''), 'SECTION');
});
