import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { classifyShape, checkCompleteness } from '../src/drafts/completeness.ts';
import { pickTool, writeToolAlert, loadTools } from '../src/drafts/tools.ts';
import type { DraftContent } from '../src/drafts/render.ts';

const seccion = (h2: string): DraftContent['sections'][number] => ({
  h2,
  paragraphs: ['Un párrafo suficientemente largo como para contar como desarrollo real de la sección, con datos y sin relleno.'],
});

function satelite(): DraftContent {
  return {
    title: 'Cómo descargar la constancia de situación fiscal en 2026 paso a paso',
    metaDescription: 'Guía corta para descargar la constancia de situación fiscal desde el portal del SAT con contraseña, sin e.firma y sin salir de casa.',
    slug: 'constancia-de-situacion-fiscal',
    primaryKeyword: 'constancia de situación fiscal',
    secondaryKeywords: ['descargar constancia sat', 'constancia fiscal'],
    h1: 'Constancia de situación fiscal: cómo descargarla',
    intro: ['Intro con la keyword: constancia de situación fiscal.'],
    ficha: { title: 'En datos', items: [{ value: 'Gratis', label: 'sin costo' }, { value: '10 min', label: 'en línea' }] },
    sections: [
      { ...seccion('Qué es la constancia de situación fiscal'), component: { type: 'table', rows: [] } },
      { ...seccion('Cómo descargarla'), component: { type: 'steps', steps: ['Uno', 'Dos'] } },
      seccion('Errores frecuentes'),
      seccion('Cuánto tarda'),
      seccion('Qué hacer si falla'),
    ],
    faqs: [{ q: '¿Cuesta?', a: 'No.' }, { q: '¿Necesito e.firma?', a: 'No.' }, { q: '¿Caduca?', a: 'No.' }],
    resumen: ['idea'],
    leadMagnet: { title: 'Kit', description: 'd', bullets: ['a', 'b'], ctaText: 'Descargar' },
  } as unknown as DraftContent;
}

test('una entrada corta y de una sola intención se trata como satélite', () => {
  const d = classifyShape(satelite());
  assert.equal(d.shape, 'satelite');
});

test('con muchas secciones, secundarias y FAQ se trata como pilar', () => {
  const d = satelite();
  d.secondaryKeywords = ['a', 'b', 'c', 'd', 'e'];
  d.sections = [
    ...d.sections,
    seccion('Cuarta'),
    seccion('Quinta'),
    seccion('Sexta'),
  ];
  d.faqs = [{ q: '1', a: 'a' }, { q: '2', a: 'a' }, { q: '3', a: 'a' }, { q: '4', a: 'a' }];
  assert.equal(classifyShape(d).shape, 'pilar');
});

test('el tipo declarado manda sobre la deducción', () => {
  const d = satelite();
  d.articleType = 'pilar';
  assert.equal(classifyShape(d).shape, 'pilar');
});

test('un pilar incompleto dice exactamente qué le falta', () => {
  const d = satelite();
  d.articleType = 'pilar';
  const r = checkCompleteness(d, '<h2>a</h2>');
  assert.equal(r.ok, false);
  assert.equal(r.shape, 'pilar');
  assert.ok(r.missing.some((m) => /al menos 7 secciones/.test(m)), r.missing.join(' | '));
  assert.ok(r.missing.some((m) => /tarjetas que estructuren/.test(m)), r.missing.join(' | '));
});

test('un satélite con todos sus bloques cumple, sin importar lo corto que sea', () => {
  const d = satelite();
  const html = '<h2>a</h2><a href="https://blog.alegra.com/mexico/x/">x</a><a href="https://blog.alegra.com/mexico/y/">y</a>';
  const r = checkCompleteness(d, html);
  assert.equal(r.shape, 'satelite');
  assert.deepEqual(r.missing, []);
});

test('sin ficha no hay completitud, ni en un satélite', () => {
  const d = satelite();
  delete d.ficha;
  const r = checkCompleteness(d, '<h2>a</h2><a href="https://blog.alegra.com/mexico/x/">x</a>');
  assert.ok(r.missing.some((m) => /ficha/.test(m)));
});

test('se elige la herramienta que encaja con el tema', () => {
  const tools = loadTools('config/tools', 'mx');
  assert.ok(tools.length > 0);
  const t = pickTool(tools, ['constancia de situacion fiscal', 'rfc']);
  assert.ok(t, 'debe encontrar una herramienta de RFC');
  assert.match(t!.url, /^https:\/\/blog\.alegra\.com\/mexico\//);
});

test('si ninguna herramienta encaja, no se inventa una', () => {
  const tools = loadTools('config/tools', 'mx');
  assert.equal(pickTool(tools, ['nomina electronica en colombia']), null);
});

test('la alerta de herramienta queda escrita con lo necesario para construirla', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alerta-'));
  const alerta = writeToolAlert({
    root: dir,
    marketId: 'mx',
    slug: 'constancia-de-situacion-fiscal',
    articleTitle: 'Constancia de situación fiscal',
    idea: { title: 'Calculadora de recargos', description: 'Calcula recargos por pago tardío con la tasa oficial.' },
  });
  assert.ok(existsSync(alerta.path));
  const md = readFileSync(alerta.path, 'utf8');
  assert.match(md, /Herramienta nueva a construir/);
  assert.match(md, /Calculadora de recargos/);
  assert.match(md, /Hasta que la herramienta exista y responda 200/);
});
