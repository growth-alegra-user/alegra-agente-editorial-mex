/**
 * Techo de tokens por mercado.
 *
 * El 6-nov el techo era uno solo para los tres mercados: México gastó 47.736 en
 * un artículo que no publicó y Panamá se quedó sin brief. Cada mercado lleva su
 * cuenta y un día nuevo empieza en cero.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { archivoTokens, hoyIso, leerGastado, sumarGastado } from '../src/jobs/tokens.ts';

const raiz = (): string => mkdtempSync(join(tmpdir(), 'tokens-'));
const HOY = '2026-11-06';
const AYER = '2026-11-05';

test('cada mercado tiene su archivo', () => {
  const r = raiz();
  assert.notEqual(archivoTokens(r, 'mx'), archivoTokens(r, 'pa'));
  assert.ok(archivoTokens(r, 'pa').includes('tokens'));
  assert.ok(archivoTokens(r, 'pa').endsWith('pa.json'));
});

test('lo gastado se acumula en el día', () => {
  const a = archivoTokens(raiz(), 'mx');
  assert.equal(leerGastado(a, HOY), 0);
  assert.equal(sumarGastado(a, HOY, 1_000), 1_000);
  assert.equal(sumarGastado(a, HOY, 500), 1_500);
  assert.equal(leerGastado(a, HOY), 1_500);
});

test('un archivo de ayer cuenta como cero', () => {
  const r = raiz();
  const a = archivoTokens(r, 'mx');
  sumarGastado(a, AYER, 9_000);
  assert.equal(leerGastado(a, HOY), 0, 'el día nuevo arranca limpio');
  assert.equal(sumarGastado(a, HOY, 100), 100);
});

test('lo gastado en un mercado no afecta a otro', () => {
  const r = raiz();
  sumarGastado(archivoTokens(r, 'mx'), HOY, 47_736);
  assert.equal(leerGastado(archivoTokens(r, 'pa'), HOY), 0);
  assert.equal(sumarGastado(archivoTokens(r, 'pa'), HOY, 13_501), 13_501);
});

test('un archivo corrupto no rompe la corrida', () => {
  const r = raiz();
  const a = archivoTokens(r, 've');
  writeFileSync(join(r, 'basura.json'), 'no soy json');
  assert.equal(leerGastado(join(r, 'basura.json'), HOY), 0);
  assert.equal(sumarGastado(a, HOY, 10), 10);
});

test('un valor negativo o inválido no resta', () => {
  const a = archivoTokens(raiz(), 'mx');
  sumarGastado(a, HOY, 500);
  assert.equal(sumarGastado(a, HOY, -200), 500);
  assert.equal(sumarGastado(a, HOY, Number.NaN), 500);
});

test('hoyIso usa la fecha del día', () => {
  assert.equal(hoyIso(new Date('2026-11-06T23:30:00Z')), '2026-11-06');
});
