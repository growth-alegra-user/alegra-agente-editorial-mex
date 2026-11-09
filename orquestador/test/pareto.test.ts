/**
 * Pareto: la foto de dónde está el dinero, calculada hoy y no guardada en Excel.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { concentracion, construirPareto, huecosDeContenido, marcarEstados, tablaMarkdown, type FilaGsc } from '../src/jobs/pareto.ts';

const fila = (url: string, query: string, clicks: number, impressions: number, position: number): FilaGsc => ({
  keys: [url, query],
  clicks,
  impressions,
  ctr: impressions > 0 ? clicks / impressions : 0,
  position,
});

const URL_A = 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/';
const URL_B = 'https://blog.alegra.com/mexico/consultar-diot/';

test('agrupa por URL y suma sus consultas', () => {
  const p = construirPareto([
    fila(URL_A, 'constancia fiscal', 10, 5_000, 7),
    fila(URL_A, 'constancia de situacion fiscal', 5, 3_000, 6),
    fila(URL_B, 'consultar diot', 300, 10_000, 3),
  ]);
  assert.equal(p.length, 2);
  const a = p.find((x) => x.url.includes('constancia'))!;
  assert.equal(a.impresiones, 8_000);
  assert.equal(a.clics, 15);
  assert.equal(a.consultas, 2);
  assert.equal(a.consultaTop, 'constancia fiscal', 'la consulta con más impresiones manda');
});

test('la posición se pondera por impresiones, no es un promedio simple', () => {
  const p = construirPareto([
    fila(URL_A, 'a', 0, 9_000, 4),
    fila(URL_A, 'b', 0, 1_000, 14),
  ]);
  // (9000*4 + 1000*14) / 10000 = 5
  assert.equal(p[0]?.posicion, 5);
});

test('ordena por potencial: la que más clics deja sobre la mesa va primero', () => {
  const p = construirPareto([
    fila(URL_B, 'diot', 300, 10_000, 3), // cerca de lo esperado para posición 3
    fila(URL_A, 'constancia', 10, 50_000, 6), // CTR ridículo en posición 6
  ]);
  assert.ok(p[0]!.url.includes('constancia'), `primera: ${p[0]!.url}`);
  assert.ok(p[0]!.potencial > p[1]!.potencial);
  assert.ok(p[0]!.brecha > 0.9);
});

test('una URL con pocas impresiones no entra: el CTR sería ruido', () => {
  const p = construirPareto([fila(URL_A, 'x', 0, 120, 12), fila(URL_B, 'y', 50, 4_000, 5)]);
  assert.equal(p.length, 1);
  assert.ok(p[0]!.url.includes('diot'));
});

test('el potencial se normaliza a 28 días venga la ventana que venga', () => {
  const ventana28 = construirPareto([fila(URL_A, 'x', 0, 28_000, 6)], { dias: 28 });
  const ventana90 = construirPareto([fila(URL_A, 'x', 0, 90_000, 6)], { dias: 90 });
  const a = ventana28[0]!.potencial;
  const b = ventana90[0]!.potencial;
  assert.ok(Math.abs(a - b) / a < 0.05, `${a} vs ${b}`);
});

test('sin intervenciones toda URL está libre; con intervención reciente queda en frío', () => {
  const p = construirPareto([fila(URL_A, 'x', 10, 20_000, 6)]);
  assert.equal(marcarEstados(p, new Map())[0]?.estado, 'libre');

  const hoy = new Date('2026-11-05T12:00:00Z');
  const hace10 = new Date(hoy.getTime() - 10 * 86_400_000).toISOString();
  const marcado = marcarEstados(p, new Map([[p[0]!.url, hace10]]), { cooldownDias: 45, hoy })[0]!;
  assert.equal(marcado.estado, 'en-frio');
  assert.equal(marcado.esperaDias, 35);
  // La cuenta corre desde la intervención (26-oct), no desde hoy: 26-oct + 45 = 10-dic.
  assert.equal(marcado.libreEl, '2026-12-10');
});

test('pasado el enfriamiento, si el CTR sigue mal, la URL es para auditar', () => {
  const p = construirPareto([fila(URL_A, 'x', 10, 50_000, 6)]);
  const hoy = new Date('2026-11-05T12:00:00Z');
  const hace60 = new Date(hoy.getTime() - 60 * 86_400_000).toISOString();
  const m = marcarEstados(p, new Map([[p[0]!.url, hace60]]), { cooldownDias: 45, hoy })[0]!;
  assert.equal(m.estado, 'auditar');
});

test('la clave de la intervención se normaliza: con barra final también enfría', () => {
  // Regresión real: el estado guardaba `.../constancia-de-situacion-fiscal/` y el
  // Pareto preguntaba por `.../constancia-de-situacion-fiscal`; la página recién
  // intervenida seguía «libre» y se volvía a ofrecer como trabajo.
  const p = construirPareto([fila(URL_A, 'x', 10, 20_000, 6)]);
  const hoy = new Date('2026-11-05T12:00:00Z');
  const hace3 = new Date(hoy.getTime() - 3 * 86_400_000).toISOString();
  const conBarra = new Map([[URL_A, hace3]]);
  const sinBarra = new Map([[URL_A.replace(/\/$/, ''), hace3]]);
  for (const mapa of [conBarra, sinBarra]) {
    const m = marcarEstados(p, mapa, { cooldownDias: 45, hoy })[0]!;
    assert.equal(m.estado, 'en-frio', `${[...mapa.keys()][0]} debe coincidir`);
  }
});

test('la concentración dice cuánto explica el corte', () => {
  const p = construirPareto([
    fila(URL_A, 'a', 0, 100_000, 6),
    fila(URL_B, 'b', 0, 1_000, 6),
  ], { minimoImpresiones: 500 });
  const c = concentracion(p, 1);
  assert.ok(c.pct > 0.98, `el top 1 debería explicar casi todo: ${c.pct}`);
  assert.equal(c.total, p.reduce((s, f) => s + f.potencial, 0));
  assert.equal(c.topN, p[0]!.potencial);
});

test('la tabla markdown muestra la URL corta y el estado', () => {
  const p = marcarEstados(construirPareto([fila(URL_A, 'x', 10, 20_000, 6)]), new Map());
  const md = tablaMarkdown(p, 5);
  assert.match(md, /\/mexico\/constancia-de-situacion-fiscal/);
  assert.match(md, /libre/);
  assert.match(md, /Potencial\/mes/);
});

test('detecta consultas con demanda donde el blog no está ni en el top 15', () => {
  const huecos = huecosDeContenido(
    [
      { query: 'declaracion anual 2026', page: URL_A, impressions: 8_000, position: 22 },
      { query: 'declaracion anual 2026', page: URL_B, impressions: 2_000, position: 31 },
      { query: 'consultar diot', page: URL_B, impressions: 9_000, position: 3 },
      { query: 'carta porte', page: URL_A, impressions: 100, position: 40 },
    ],
    { minimoImpresiones: 500, desdePosicion: 15 },
  );
  assert.equal(huecos.length, 1);
  assert.equal(huecos[0]?.consulta, 'declaracion anual 2026');
  assert.equal(huecos[0]?.impresiones, 10_000);
  assert.equal(huecos[0]?.mejorPosicion, 22);
});
