/**
 * El esqueleto del brief se comprueba en el artículo.
 *
 * Un brief que propone secciones y un artículo que las ignora es el brief más
 * caro posible: se paga y no manda. Aquí se verifica que el evaluador lo detecta
 * como bloqueante y que el prompt del redactor lleva el contrato.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { coberturaOutline, evaluarArticulo } from '../src/drafts/evaluacion.ts';
import { buildUserPrompt } from '../src/drafts/generate.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';

const OUTLINE = [
  { h2: 'Contalink y Alegra: qué es cada uno', h3: ['Para quién es cada sistema'] },
  { h2: 'Precios y planes en México', h3: ['Qué incluye cada plan'] },
  { h2: 'Facturación electrónica y soporte', h3: [] },
];

const html = (...secciones: string[]): string =>
  ['<p>Comparativa de Alegra y Contalink para pymes mexicanas, con precios y funciones explicadas.</p>', ...secciones].join('\n');

test('las secciones que aparecen cuentan como cumplidas aunque cambien artículos', () => {
  const r = coberturaOutline(
    html('<h2>Contalink y Alegra: que es cada uno</h2><p>Texto suficiente para la sección de prueba.</p>', '<h2>Precios y planes en México</h2><p>Texto.</p>'),
    OUTLINE,
  );
  assert.equal(r.cubiertos.length, 2);
  assert.deepEqual(r.faltan, ['Facturación electrónica y soporte']);
});

test('un H2 con otro tema no cubre la sección del brief', () => {
  const r = coberturaOutline(html('<h2>Precios y tarifas de la competencia</h2><p>T.</p>'), OUTLINE);
  assert.equal(r.faltan.length, 3);
});

test('un artículo al que le falta una sección del brief no se publica', () => {
  const ev = evaluarArticulo(
    html('<h2>Contalink y Alegra: qué es cada uno</h2><p>Texto.</p>', '<h2>Precios y planes en México</h2><p>Texto.</p>'),
    {
      market: 'mx',
      scope: { host: 'blog.alegra.com', pathPrefix: '/mexico' },
      tipo: 'COMPARISON',
      outline: OUTLINE,
    },
  );
  assert.equal(ev.ok, false);
  assert.ok(ev.errores.some((e) => /falta la sección que pidió el brief/.test(e)), ev.errores.join(' | '));
  const falta = ev.faltantes.find((f) => f.id === 'outline_brief');
  assert.ok(falta, 'la sección ausente es un requisito accionable');
  assert.equal(falta?.nivel, 'MUST_COVER');
  assert.match(falta?.descripcion ?? '', /Facturación electrónica y soporte/);
});

test('sin outline del brief no se exige ninguna sección', () => {
  const ev = evaluarArticulo(html('<h2>Lo que sea</h2><p>Texto.</p>'), {
    market: 'mx',
    scope: { host: 'blog.alegra.com', pathPrefix: '/mexico' },
  });
  assert.equal(ev.errores.some((e) => /pidió el brief/.test(e)), false);
});

test('el prompt del redactor lleva el contrato de estructura con sus H3', () => {
  const prompt = buildUserPrompt({
    market: { id: 'mx', countryCode: 'MX', locale: 'es-MX', currency: 'MXN', currencySymbol: '$', host: 'blog.alegra.com', basePath: '/mexico', tone: { person: 'cercano', register: 'profesional' }, officialSources: [] } as never,
    alert: { url: 'https://blog.alegra.com/mexico/alegra-vs-contalink/', kind: 'CTR_COLLAPSE', severity: 'ROJO', current: { clicks: 5, impressions: 14626, ctr: 0.0003, position: 6.4 } } as unknown as ScoredAlert,
    outline: OUTLINE,
    internalUrls: [],
  } as never);
  assert.match(prompt, /CONTRATO DE ESTRUCTURA/);
  assert.match(prompt, /Precios y planes en México/);
  assert.match(prompt, /Qué incluye cada plan/);
  assert.match(prompt, /sin añadir otros H2/);
});
