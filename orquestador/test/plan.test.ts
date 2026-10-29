import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planFromDraft, planFromDecision, planSummary, slugOfUrl, INVARIANTS } from '../src/drafts/plan.ts';
import { validateDraft } from '../src/drafts/seo.ts';
import { renderDraft, type DraftContent } from '../src/drafts/render.ts';

const URL_OBJETIVO = 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/';

const contenido: DraftContent = {
  title: 'Constancia de Situación Fiscal: guía para descargarla en línea',
  metaDescription:
    'Descarga tu constancia de situación fiscal en línea sin acudir al SAT. Guía paso a paso, requisitos y solución de errores comunes. Gratis y rápido.',
  slug: 'constancia-de-situacion-fiscal',
  primaryKeyword: 'constancia de situación fiscal',
  secondaryKeywords: ['constancia fiscal sat', 'descargar constancia sat'],
  h1: 'Constancia de Situación Fiscal: guía para descargarla en línea',
  intro: ['La constancia de situación fiscal se pide en cada trámite.'],
  sections: [
    {
      h2: 'Qué es la constancia de situación fiscal',
      paragraphs: ['Texto sobre constancia fiscal sat.'],
      component: { type: 'steps', items: ['Entra al portal', 'Descarga el PDF'] },
    },
    {
      h2: 'Cómo descargar la constancia de situación fiscal',
      paragraphs: ['Puedes descargar constancia sat en línea.'],
      component: { type: 'interlink', url: 'https://blog.alegra.com/mexico/otro/', title: 'Otro artículo' },
    },
    { h2: 'Errores frecuentes con la constancia de situación fiscal', paragraphs: ['Texto.'] },
  ],
  faqs: [{ q: '¿Es gratis?', a: 'Sí.' }],
};

test('el plan dice exactamente qué se toca', () => {
  const plan = planFromDraft(contenido, URL_OBJETIVO);
  const campos = plan.changes.map((c) => c.field);

  assert.ok(campos.some((c) => /Título/.test(c)), 'debe indicar el título');
  assert.ok(campos.some((c) => /Meta description/.test(c)), 'debe indicar la meta');
  assert.ok(campos.some((c) => /H2/.test(c)), 'debe indicar los H2');
  assert.ok(campos.some((c) => /Componentes/.test(c)), 'debe indicar los componentes');

  // El valor propuesto del título debe estar, para poder compararlo.
  const titulo = plan.changes.find((c) => /Título/.test(c.field));
  assert.equal(titulo?.to, contenido.title);
});

test('el plan NO propone ningún cambio de URL ni de slug', () => {
  const plan = planFromDraft(contenido, URL_OBJETIVO);
  const campos = plan.changes.map((c) => c.field.toLowerCase());
  assert.ok(!campos.some((c) => /slug|url|permalink|canonical|redirecci/.test(c)));

  assert.equal(plan.url, URL_OBJETIVO);
  assert.equal(plan.slug, 'constancia-de-situacion-fiscal');
  assert.ok(plan.invariants.some((i) => /URL publicada no cambia/.test(i)));
});

test('las salvaguardas se declaran siempre', () => {
  assert.equal(INVARIANTS.length, 3);
  assert.ok(INVARIANTS.some((i) => /canonical/.test(i)));
  assert.ok(INVARIANTS.some((i) => /No se publica/.test(i)));
});

test('el plan mínimo también declara la URL como intocable', () => {
  const plan = planFromDecision({ url: URL_OBJETIVO, action: 'Intervenir la URL existente', signal: 'CTR_COLLAPSE (ROJO)' });
  assert.ok(plan.changes.length >= 2);
  assert.ok(plan.invariants.some((i) => /URL publicada no cambia/.test(i)));
  assert.ok(plan.invariants.some((i) => /Sin plan detallado/.test(i)));
});

test('el resumen de una línea no se desborda', () => {
  const plan = planFromDraft(contenido, URL_OBJETIVO);
  assert.ok(planSummary(plan).length <= 220);
});

test('slugOfUrl extrae el último segmento', () => {
  assert.equal(slugOfUrl(URL_OBJETIVO), 'constancia-de-situacion-fiscal');
  assert.equal(slugOfUrl('https://blog.alegra.com/mexico/a/b/'), 'b');
});

test('la validación rechaza un borrador que intente cambiar el slug', () => {
  const html = renderDraft(contenido);
  const scope = { host: 'blog.alegra.com', pathPrefix: '/mexico/', expectedSlug: 'slug-real-de-la-url' };
  const r = validateDraft(html, contenido, scope);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /slug NO puede cambiar/.test(e)));
});

test('la validación aprueba cuando el slug coincide con la URL publicada', () => {
  const html = renderDraft(contenido);
  const scope = { host: 'blog.alegra.com', pathPrefix: '/mexico/', expectedSlug: contenido.slug };
  const r = validateDraft(html, contenido, scope);
  assert.ok(!r.errors.some((e) => /slug NO puede cambiar/.test(e)));
});
