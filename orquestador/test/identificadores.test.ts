/**
 * En Panamá el identificador es RUC, en Venezuela RIF y en México RFC. El
 * 27-11 Panamá iba a publicar un artículo sobre «consultar rfc»: la consulta
 * venía de México y nadie comprobó que allí ese término no existe.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { corregirIdentificador, explicarCorreccion, identificadorDe } from '../src/editorial/identificadores.ts';

test('cada mercado conoce su identificador', () => {
  assert.equal(identificadorDe('mx')?.local, 'rfc');
  assert.equal(identificadorDe('pa')?.local, 'ruc');
  assert.equal(identificadorDe('ve')?.local, 'rif');
});

test('«consultar rfc» en Panamá se trabaja como «consultar ruc»', () => {
  const r = corregirIdentificador('consultar rfc', 'pa');
  assert.equal(r.consulta, 'consultar ruc');
  assert.equal(r.ajeno, 'rfc');
  assert.equal(r.cambiado, true);
  assert.match(explicarCorreccion('rfc', 'pa'), /RUC/);
});

test('la consulta correcta no se toca', () => {
  const r = corregirIdentificador('consultar ruc', 'pa');
  assert.equal(r.consulta, 'consultar ruc');
  assert.equal(r.ajeno, null);
  assert.equal(r.cambiado, false);
});

test('en México el ajeno es RUC y en Venezuela es RFC', () => {
  assert.equal(corregirIdentificador('validar ruc', 'mx').consulta, 'validar rfc');
  assert.equal(corregirIdentificador('consultar rfc', 've').consulta, 'consultar rif');
});

test('un mercado desconocido no altera nada', () => {
  const r = corregirIdentificador('consultar rfc', 'co');
  assert.equal(r.consulta, 'consultar rfc');
  assert.equal(r.ajeno, null);
});
