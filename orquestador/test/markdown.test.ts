import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markdownToDraft, parseHybrid, inline } from '../src/drafts/markdown.ts';
import { renderDraft } from '../src/drafts/render.ts';
import { countWords, extractHeadings } from '../src/drafts/seo.ts';

const MUESTRA = `title: Qué es el CUFE y cómo se consulta en Panamá
metaDescription: El CUFE es el código único de factura electrónica. Aprende qué es, dónde consultarlo y qué hacer si la DGI rechaza tu comprobante en Panamá.
slug: que-es-cufe
primaryKeyword: qué es cufe
secondaryKeywords: cufe panamá; consultar cufe
articleType: satelite
funnel: TOFU
---

El CUFE es el código único que identifica cada factura electrónica en Panamá. Sin él, la DGI no puede validar la operación.

:::ficha
33100 | Búsquedas mensuales | azul
0,06% | CTR de esta página | amarillo
:::

## Qué es el CUFE

El **CUFE** es una cadena que la DGI asigna a cada comprobante. Se obtiene al [consultar la factura](https://blog.alegra.com/panama/factura-electronica-panama/) en el portal oficial.

- Primer dato importante.
- Segundo dato importante.

:::cards
- **Identifica la factura** — es único por comprobante.
- **Permite verificarla** — la DGI puede rastrear la operación.
:::

:::steps
1. Entra al portal de la DGI.
2. Introduce el número de factura.
:::

## Cómo se consulta

| Paso | Dónde |
| --- | --- |
| 1 | Portal DGI |
| 2 | Factura emitida |

## Preguntas frecuentes

### ¿Qué pasa si el CUFE no aparece?

La factura puede estar en proceso de validación; revisa en 24 horas.

### ¿El CUFE cambia?

No cambia: es fijo por comprobante.
`;

test('la cabecera de datos se separa del cuerpo', () => {
  const h = parseHybrid(MUESTRA);
  assert.ok(h);
  assert.equal(h.meta['primarykeyword'], 'qué es cufe');
  assert.match(h.body, /^El CUFE es el código único/);
});

test('el Markdown produce la misma estructura que el camino JSON', () => {
  const h = parseHybrid(MUESTRA)!;
  const d = markdownToDraft(h.meta, h.body);

  assert.equal(d.title, 'Qué es el CUFE y cómo se consulta en Panamá');
  assert.equal(d.slug, 'que-es-cufe');
  assert.deepEqual(d.secondaryKeywords, ['cufe panamá', 'consultar cufe']);
  assert.equal(d.faqs.length, 2);
  assert.equal(d.ficha?.items.length, 2);
  assert.equal(d.sections.length, 2);
});

test('las tarjetas, pasos y tablas siguen siendo componentes de diseño', () => {
  const h = parseHybrid(MUESTRA)!;
  const d = markdownToDraft(h.meta, h.body);

  const tarjetas = d.sections[0]?.component;
  assert.equal(tarjetas?.type, 'cards');
  assert.equal(tarjetas && tarjetas.type === 'cards' ? tarjetas.items.length : 0, 2);

  assert.equal(d.sections[1]?.component?.type, 'table');

  const pasos = d.sections
    .flatMap((s) => [s.component, ...(s.extra ?? [])])
    .filter((c) => c?.type === 'steps')
    .at(0);
  assert.equal(pasos?.type, 'steps');
});

test('el HTML conserva negritas, enlaces, tabla y ficha en su sitio', () => {
  const h = parseHybrid(MUESTRA)!;
  const html = renderDraft(markdownToDraft(h.meta, h.body));

  assert.match(html, /<strong>CUFE<\/strong>/);
  assert.match(html, /<a href="https:\/\/blog\.alegra\.com\/panama\/factura-electronica-panama\/">/);
  assert.match(html, /<table/);
  assert.match(html, /<ul>/);

  // La ficha va después de la introducción y antes del primer H2.
  const ficha = html.indexOf('ie-num');
  assert.ok(ficha > 0, 'la ficha debe existir');
  assert.ok(ficha < html.indexOf('<h2>'), 'la ficha va antes del primer H2');
});

test('los encabezados y las palabras que cuenta el validador salen bien', () => {
  const h = parseHybrid(MUESTRA)!;
  const html = renderDraft(markdownToDraft(h.meta, h.body));
  const h2 = extractHeadings(html).filter((x) => x.level === 2);
  assert.equal(h2.length, 3); // dos del cuerpo + preguntas frecuentes
  assert.ok(countWords(html) > 40);
});

test('el texto sin negrita ni enlaces se escapa', () => {
  assert.equal(inline('5 < 6 y 7 > 2'), '5 &lt; 6 y 7 &gt; 2');
});
