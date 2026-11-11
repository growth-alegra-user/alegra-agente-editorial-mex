import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  cortar,
  estimarUnidades,
  guardarEstado,
  leerEstado,
  puedeGastar,
  registrar,
  resumenConsumo,
  UNIDADES_POR_FILA,
} from '../src/connectors/ahrefs-presupuesto.ts';

const HOY = new Date('2026-11-11T12:00:00Z');
const TOPE = { dia: 1_000, mes: 10_000 };

test('el coste se estima por fila, con suelo de una llamada', () => {
  assert.equal(UNIDADES_POR_FILA, 42);
  assert.equal(estimarUnidades(0), 0);
  assert.equal(estimarUnidades(1), 42);
  assert.equal(estimarUnidades(6), 252);
});

test('sin consumo previo la llamada cabe y el permiso lo dice', () => {
  const estado = leerEstado(join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json'), HOY);
  const p = puedeGastar(estado, 6, HOY, TOPE);
  assert.equal(p.permitido, true);
  assert.equal(p.unidades, 252);
  assert.equal(p.hoy, 0);
});

test('al pasarse del tope diario corta antes de gastar', () => {
  let estado = leerEstado(join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json'), HOY);
  estado = registrar(estado, 20, HOY); // 840
  assert.equal(puedeGastar(estado, 3, HOY, TOPE).permitido, true); // 840+126 = 966 ≤ 1.000
  const p = puedeGastar(estado, 10, HOY, TOPE);
  assert.equal(p.permitido, false);
  assert.match(p.motivo, /tope diario/);
});

test('el tope mensual también corta', () => {
  let estado = leerEstado(join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json'), HOY);
  for (let i = 0; i < 40; i += 1) estado = registrar(estado, 6, HOY); // 10.080 > 10.000
  const p = puedeGastar(estado, 1, HOY, { dia: 99_999, mes: 10_000 });
  assert.equal(p.permitido, false);
  assert.match(p.motivo, /tope mensual/);
});

test('AHREFS_PRESUPUESTO=0 deja pasar pero sigue contando', () => {
  const ruta = join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json');
  let estado = leerEstado(ruta, HOY);
  estado = registrar(estado, 100, HOY); // 4.200, por encima del tope diario
  const antes = process.env.AHREFS_PRESUPUESTO;
  process.env.AHREFS_PRESUPUESTO = '0';
  try {
    assert.equal(puedeGastar(estado, 10, HOY, TOPE).permitido, true);
    assert.equal(estado.unidadesMes, 4_200);
  } finally {
    if (antes === undefined) delete process.env.AHREFS_PRESUPUESTO;
    else process.env.AHREFS_PRESUPUESTO = antes;
  }
});

test('el estado persiste y el cambio de mes reinicia los totales', () => {
  const ruta = join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json');
  let estado = leerEstado(ruta, HOY);
  estado = registrar(estado, 6, HOY);
  guardarEstado(ruta, estado);
  assert.equal(leerEstado(ruta, HOY).unidadesMes, 252);

  const diciembre = new Date('2026-12-01T09:00:00Z');
  const limpio = leerEstado(ruta, diciembre);
  assert.equal(limpio.mes, '2026-12');
  assert.equal(limpio.unidadesMes, 0);
});

test('un estado corrupto no tumba la corrida', () => {
  const ruta = join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json');
  writeFileSync(ruta, '{no es json', 'utf8');
  assert.equal(leerEstado(ruta, HOY).unidadesMes, 0);
});

test('el resumen dice llamadas, filas, unidades y tope', () => {
  let estado = leerEstado(join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json'), HOY);
  estado = registrar(estado, 6, HOY);
  estado = registrar(estado, 10, HOY);
  const t = resumenConsumo(estado, HOY, { dia: 6_000, mes: 60_000 });
  assert.match(t, /2 llamada\(s\) · 16 fila\(s\) · ≈672 unidades/);
  assert.match(t, /hoy 672\/6,000/);
});

test('los cortes se guardan para poder explicarlos, sin crecer sin freno', () => {
  let estado = leerEstado(join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json'), HOY);
  for (let i = 0; i < 15; i += 1) estado = cortar(estado, `corte ${i}`, HOY);
  assert.equal(estado.cortes.length, 10);
  assert.equal(estado.cortes.at(-1)!.motivo, 'corte 14');
});

test('el tope se puede bajar por entorno', () => {
  const antes = process.env.AHREFS_TOPE_DIA;
  process.env.AHREFS_TOPE_DIA = '100';
  try {
    const estado = leerEstado(join(mkdtempSync(join(tmpdir(), 'ah-')), 'ahrefs.json'), HOY);
    assert.equal(puedeGastar(estado, 10, HOY).permitido, false);
  } finally {
    if (antes === undefined) delete process.env.AHREFS_TOPE_DIA;
    else process.env.AHREFS_TOPE_DIA = antes;
  }
});
