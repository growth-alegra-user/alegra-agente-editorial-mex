import assert from 'node:assert/strict';
import { test } from 'node:test';

import { filtrarAsignadas, type BriefOutline } from '../src/llm/brief.ts';
import { buildUserPrompt } from '../src/drafts/generate.ts';
import { evaluarPuertas } from '../src/drafts/puertas.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';

/**
 * El redactor recibe exactamente lo que la puerta valida.
 *
 * El rechazo ve-libro-diario (2026-11-13) se cayó por cuatro frases que el brief
 * inventó: «libro diario Venezuela», «obligación libro diario SENIAT», «asiento
 * contable libro diario» y «errores libro diario». El redactor nunca las vio y
 * la puerta las exigió igual.
 */

const SECUNDARIAS = ['asiento contable', 'libro mayor', 'unidad tributaria'];

const OUTLINE = (): BriefOutline[] => [
  { h2: '¿Qué es el libro diario?', purpose: 'definir', h3: [], keywords: ['libro diario Venezuela', 'obligación libro diario SENIAT'] },
  { h2: '¿Cómo se registra paso a paso?', purpose: 'procedimiento', h3: [], keywords: ['asiento contable libro diario', 'asiento contable'] },
  { h2: 'Errores frecuentes', purpose: 'riesgos', h3: [], keywords: ['errores libro diario'] },
  { h2: 'Libro diario digital', purpose: 'herramientas', h3: [], keywords: ['libro mayor'] },
];

const MERCADO = {
  id: 've',
  countryCode: 'VE',
  locale: 'es-VE',
  currency: 'USD',
  currencySymbol: '$',
  host: 'blog.alegra.com',
  basePath: '/venezuela',
  tone: { person: 'cercano', register: 'profesional' },
  officialSources: [],
};

const ALERTA = {
  url: 'https://blog.alegra.com/venezuela/libro-diario/',
  kind: 'DEMANDA',
  severity: 'ALTA',
  current: { clicks: 0, impressions: 5000, ctr: 0.001, position: 12 },
} as unknown as ScoredAlert;

test('solo sobreviven las keywords aprobadas; las inventadas se descartan con traza', () => {
  const outline = OUTLINE();
  const descartadas = filtrarAsignadas(outline, SECUNDARIAS);
  assert.deepEqual(descartadas.sort(), [
    'asiento contable libro diario',
    'errores libro diario',
    'libro diario Venezuela',
    'obligación libro diario SENIAT',
  ].sort());
  assert.deepEqual(outline.map((o) => o.keywords), [[], ['asiento contable'], [], ['libro mayor']]);
  // La forma exacta de la aprobada se conserva, no su variante.
  assert.deepEqual(outline[1]!.keywords, ['asiento contable']);
  assert.deepEqual(outline[3]!.keywords, ['libro mayor']);
  assert.deepEqual(outline[0]!.keywords, []);
  assert.deepEqual(outline[2]!.keywords, []);
});

test('la keyword principal y las secundarias aprobadas no se tocan', () => {
  const outline = OUTLINE().map((o) => ({ ...o }));
  filtrarAsignadas(outline, SECUNDARIAS);
  const asignadas = outline.flatMap((o) => o.keywords);
  for (const k of asignadas) assert.ok(SECUNDARIAS.includes(k), `«${k}» no es una secundaria aprobada`);
  assert.deepEqual([...new Set(asignadas)].sort(), ['asiento contable', 'libro mayor'].sort());
});

test('el contrato del redactor dice qué debe mencionar en cada sección', () => {
  const outline = OUTLINE();
  filtrarAsignadas(outline, SECUNDARIAS);
  const prompt = buildUserPrompt({
    market: MERCADO as never,
    alert: ALERTA,
    outline: outline.map((o) => ({ h2: o.h2, h3: o.h3, keywords: o.keywords })),
    internalUrls: [],
  } as never);
  assert.match(prompt, /CONTRATO DE ESTRUCTURA/);
  assert.match(prompt, /Debe mencionar: «asiento contable»/);
  assert.match(prompt, /Debe mencionar: «libro mayor»/);
  assert.doesNotMatch(prompt, /obligación libro diario SENIAT/);
  assert.doesNotMatch(prompt, /errores libro diario/);
});

test('lo que el prompt pide es lo mismo que la puerta exige', () => {
  const outline = OUTLINE();
  filtrarAsignadas(outline, SECUNDARIAS);
  const contrato = outline.map((o) => ({ h2: o.h2, h3: o.h3, keywords: o.keywords }));
  const prompt = buildUserPrompt({ market: MERCADO as never, alert: ALERTA, outline: contrato, internalUrls: [] } as never);

  // Para cada frase del contrato, la puerta la tiene que estar midiendo.
  const html =
    '<h1>Libro diario</h1><h2>¿Qué es el libro diario?</h2><p>Texto.</p>' +
    '<h2>¿Cómo se registra paso a paso?</h2><p>Aquí no aparece la frase exigida.</p>' +
    '<h2>Errores frecuentes</h2><p>Texto.</p>' +
    '<h2>Libro diario digital</h2><p>Texto.</p>';
  const salida = evaluarPuertas({
    html,
    h1: 'Libro diario en Venezuela: qué es y cómo se lleva',
    metaTitulo: 'Libro diario en Venezuela: qué es y cómo se lleva',
    keyword: 'libro diario',
    secundarias: [],
    asignaciones: contrato.map((c) => ({ h2: c.h2, keywords: c.keywords })).filter((c) => c.keywords.length > 0),
  });
  for (const k of ['asiento contable', 'libro mayor']) {
    assert.ok(prompt.includes(`Debe mencionar: «${k}»`), `el prompt no pide «${k}»`);
    assert.ok(
      salida.bloqueantes.some((e) => e.includes(`«${k}»`)),
      `la puerta no mide «${k}», que sí se pidió en el contrato`,
    );
  }
});
