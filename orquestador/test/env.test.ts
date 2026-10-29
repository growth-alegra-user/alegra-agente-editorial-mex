import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripQuotes } from '../src/auth.ts';

test('quita comillas dobles y simples de los valores de .env', () => {
  assert.equal(stripQuotes('"valor"'), 'valor');
  assert.equal(stripQuotes("'valor'"), 'valor');
  assert.equal(stripQuotes('valor'), 'valor');
  assert.equal(stripQuotes('"con espacio interno"'), 'con espacio interno');
  // Una contraseña de aplicación de WordPress se muestra con espacios.
  assert.equal(stripQuotes('"abcd efgh ijkl mnop"'), 'abcd efgh ijkl mnop');
});

test('no toca valores que sólo llevan una comilla o están vacíos', () => {
  assert.equal(stripQuotes('"'), '"');
  assert.equal(stripQuotes(''), '');
  assert.equal(stripQuotes('"a'), '"a');
  assert.equal(stripQuotes('a"'), 'a"');
});

test('regresión: un usuario con comillas producía invalid_username en WordPress', () => {
  // El cargador dejaba `"fernanda"` y la cabecera Basic se armaba con comillas.
  const raw = '"fernanda"';
  assert.notEqual(raw, stripQuotes(raw));
  assert.equal(stripQuotes(raw).includes('"'), false);
});
