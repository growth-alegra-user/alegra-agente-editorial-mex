import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirTrabajoDelDia, type OportunidadDia } from '../src/jobs/seleccion.ts';

const HOY = new Date('2026-11-04T12:00:00Z');
const hace = (dias: number): string => new Date(HOY.getTime() - dias * 86_400_000).toISOString();

const op = (p: Partial<OportunidadDia>): OportunidadDia => ({
  decision: 'INTERVENIR',
  prioridad: 10_000,
  url: 'https://blog.alegra.com/mexico/certifica/',
  query: 'certifica',
  volumen: 15_000,
  impresiones: 20_080,
  ctr: 0.0104,
  posicion: 6,
  ...p,
});

test('con un hueco real se publica, aunque haya entradas mejorables', () => {
  const r = elegirTrabajoDelDia({
    hoy: HOY,
    oportunidades: [
      op({ decision: 'CREAR_CON_ACTIVO', url: null, query: 'rfc consulta', volumen: 14_000, prioridad: 14_000 }),
      op({}),
    ],
    inventario: [],
    intervenidas: new Map(),
  });
  assert.equal(r.tipo, 'PUBLICAR');
  assert.match(r.motivo, /hueco real/);
});

test('sin hueco se optimiza la que tiene demanda y no rinde', () => {
  const r = elegirTrabajoDelDia({
    hoy: HOY,
    oportunidades: [op({}), op({ url: 'https://blog.alegra.com/mexico/otra/', prioridad: 9_000 })],
    inventario: [],
    intervenidas: new Map(),
  });
  assert.equal(r.tipo, 'OPTIMIZAR');
  assert.equal(r.url, 'https://blog.alegra.com/mexico/certifica/');
  assert.match(r.motivo, /impresiones/);
});

test('si todo lo mejorable está en enfriamiento, se refresca la más antigua', () => {
  const url = 'https://blog.alegra.com/mexico/certifica/';
  const r = elegirTrabajoDelDia({
    hoy: HOY,
    oportunidades: [op({ url })],
    inventario: [
      { url, slug: 'certifica', title: 'Certifica', modified: hace(3) },
      { url: 'https://blog.alegra.com/mexico/vieja/', slug: 'vieja', title: 'Entrada antigua', modified: hace(700) },
      { url: 'https://blog.alegra.com/mexico/media/', slug: 'media', title: 'Entrada media', modified: hace(120) },
    ],
    intervenidas: new Map([[url, hace(2)]]),
  });
  assert.equal(r.tipo, 'OPTIMIZAR');
  assert.equal(r.url, 'https://blog.alegra.com/mexico/vieja/');
  assert.match(r.motivo, /refresco por antigüedad/);
});

test('el enfriamiento también protege al refresco por antigüedad', () => {
  const vieja = 'https://blog.alegra.com/mexico/vieja/';
  const r = elegirTrabajoDelDia({
    hoy: HOY,
    oportunidades: [],
    inventario: [
      { url: vieja, slug: 'vieja', title: 'Vieja', modified: hace(700) },
      { url: 'https://blog.alegra.com/mexico/otra/', slug: 'otra', title: 'Otra', modified: hace(400) },
    ],
    intervenidas: new Map([[vieja, hace(5)]]),
  });
  assert.equal(r.url, 'https://blog.alegra.com/mexico/otra/');
});

test('solo se queda sin trabajo si todo el inventario está en enfriamiento', () => {
  const a = 'https://blog.alegra.com/mexico/a/';
  const r = elegirTrabajoDelDia({
    hoy: HOY,
    oportunidades: [],
    inventario: [{ url: a, slug: 'a', title: 'A', modified: hace(300) }],
    intervenidas: new Map([[a, hace(4)]]),
  });
  assert.equal(r.tipo, 'NADA');
  assert.equal(r.esperaDias, 11);
});

test('una consulta sin demanda suficiente no abre un artículo nuevo', () => {
  const r = elegirTrabajoDelDia({
    hoy: HOY,
    oportunidades: [op({ decision: 'CREAR_CON_ACTIVO', url: null, query: 'x', volumen: 120, impresiones: 90, prioridad: 120 })],
    inventario: [{ url: 'https://blog.alegra.com/mexico/v/', slug: 'v', title: 'V', modified: hace(90) }],
    intervenidas: new Map(),
  });
  assert.equal(r.tipo, 'OPTIMIZAR');
  assert.equal(r.url, 'https://blog.alegra.com/mexico/v/');
});
