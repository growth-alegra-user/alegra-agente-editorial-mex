import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAlertas, buildSeries } from '../src/pipeline/alertas.ts';
import { loadMarkets } from '../src/markets.ts';
import { resolve } from 'node:path';

const { markets } = loadMarkets(resolve(import.meta.dirname, '..', 'config', 'markets'));
const mx = markets.find((m) => m.id === 'mx')!;

test('los anclajes de una misma página se suman, no se descartan', () => {
  // Regresión: GSC devuelve `/x/#¿Como_obtener...` como "página" aparte.
  // Conservar solo la variante más vista borraba ~28% de las impresiones.
  const result = runAlertas({
    market: mx,
    current: [
      { page: 'https://blog.alegra.com/mexico/x/', clicks: 100, impressions: 10_000, ctr: 0.01, position: 4 },
      { page: 'https://blog.alegra.com/mexico/x/#%C2%BFComo_obtener', clicks: 20, impressions: 5_000, ctr: 0.004, position: 10 },
    ],
    previous: [],
    currentWindow: { start: '2026-09-28', end: '2026-10-25' },
    previousWindow: { start: '2026-08-31', end: '2026-09-27' },
  });

  assert.equal(result.totals.clicks, 120, 'los clics se suman');
  assert.equal(result.totals.impressions, 15_000, 'las impresiones se suman');
  assert.equal(result.totals.pages, 1, 'sigue siendo una sola página');
  assert.equal(result.mergedVariants, 1);
});

test('la posición se pondera por impresiones, no se promedia a secas', () => {
  const { series } = buildSeries(
    [
      { page: 'https://blog.alegra.com/mexico/y/', clicks: 100, impressions: 10_000, ctr: 0.01, position: 4 },
      { page: 'https://blog.alegra.com/mexico/y/#ancla', clicks: 20, impressions: 5_000, ctr: 0.004, position: 10 },
    ],
    [],
    mx,
  );
  assert.equal(series.length, 1);
  // (4*10.000 + 10*5.000) / 15.000 = 6, no el promedio simple (7).
  assert.equal(series[0]!.current.position, 6);
});

test('http y https de la misma página cuentan una sola vez en el inventario', () => {
  const { series } = buildSeries(
    [
      { page: 'https://blog.alegra.com/mexico/z/', clicks: 50, impressions: 1_000, ctr: 0.05, position: 3 },
      { page: 'http://blog.alegra.com/mexico/z/', clicks: 10, impressions: 200, ctr: 0.05, position: 3 },
    ],
    [],
    mx,
  );
  assert.equal(series.length, 1);
  assert.equal(series[0]!.current.impressions, 1_200);
});

test('el total del mercado conserva todas las impresiones de sus filas', () => {
  const rows = [
    { page: 'https://blog.alegra.com/mexico/a/', clicks: 1, impressions: 100, ctr: 0.01, position: 5 },
    { page: 'https://blog.alegra.com/mexico/b/', clicks: 1, impressions: 300, ctr: 0.003, position: 8 },
    { page: 'https://blog.alegra.com/mexico/b/#ancla', clicks: 1, impressions: 50, ctr: 0.02, position: 9 },
    { page: 'https://www.alegra.com/mexico/c/', clicks: 999, impressions: 9999, ctr: 0.1, position: 1 },
  ];
  const result = runAlertas({
    market: mx,
    current: rows,
    previous: [],
    currentWindow: { start: '2026-09-28', end: '2026-10-25' },
    previousWindow: { start: '2026-08-31', end: '2026-09-27' },
  });
  assert.equal(result.totals.impressions, 450, 'suma 100+300+50 y excluye el host ajeno');
  assert.equal(result.totals.pages, 2);
});
