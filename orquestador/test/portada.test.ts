import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildPortadaHtml, PORTADA_W, PORTADA_H } from '../src/jobs/portada.ts';
import { renderDraft } from '../src/drafts/render.ts';

const base = {
  title: 'Cómo calcular el IGTF en una factura',
  kicker: 'Venezuela',
  market: 'VES',
};

test('la portada usa la medida de imagen destacada 1200×630', () => {
  const html = buildPortadaHtml(base);
  assert.equal(PORTADA_W, 1200);
  assert.equal(PORTADA_H, 630);
  assert.match(html, /width:1200px;height:630px/);
});

test('la portada lleva el título, el país y la marca', () => {
  const html = buildPortadaHtml(base);
  assert.ok(html.includes('Cómo calcular el IGTF en una factura'));
  assert.ok(html.includes('Venezuela'));
  assert.ok(html.includes('Inteligencia Empresarial'));
});

test('la portada escapa el HTML del título en vez de romper la imagen', () => {
  const html = buildPortadaHtml({ ...base, title: 'RIF <b>y</b> facturación' });
  assert.ok(html.includes('&lt;b&gt;'));
  assert.ok(!html.includes('<b>y</b>'));
});

test('la portada no repite el país en dos sitios', () => {
  const html = buildPortadaHtml(base);
  const veces = html.split('Venezuela').length - 1;
  assert.equal(veces, 1, 'el país aparece una sola vez');
});

test('el artículo abre con la imagen principal pegada al H1', () => {
  const draft = {
    slug: 'prueba',
    title: 'Título de prueba',
    h1: 'Título de prueba',
    metaDescription: 'Meta de prueba con la keyword',
    primaryKeyword: 'prueba',
    secondaryKeywords: ['a', 'b'],
    intro: ['Párrafo de entrada.'],
    sections: [{ h2: 'Sección', paragraphs: ['Texto.'] }],
    faqs: [{ q: '¿P?', a: 'R.' }],
    articleType: 'satelite' as const,
    funnel: 'TOFU' as const,
  };
  const sinHero = renderDraft(draft as never);
  const conHero = renderDraft(draft as never, { heroUrl: 'portada.png' });

  assert.ok(!sinHero.includes('ie-hero'), 'sin portada no inventa una imagen');
  assert.match(conHero, /<figure class="ie-hero"><img src="portada\.png"/);
  // La imagen va después del H1, nunca antes.
  assert.ok(conHero.indexOf('</h1>') < conHero.indexOf('ie-hero'));
});
