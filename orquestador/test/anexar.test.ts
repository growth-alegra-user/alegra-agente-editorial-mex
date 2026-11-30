/**
 * Anexar no puede perder nada: el artículo publicado entra literal y solo se le
 * suman las secciones que no tenía. Es la garantía que hacía imposible la
 * reescritura de Venezuela (54 bloques protegidos borrados en cada intento).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { mezclarSecciones } from "../src/drafts/anexar.ts";
import { validateDraft, DEFAULT_RULES } from "../src/drafts/seo.ts";

const publicado = [
  '<p>Intro del artículo publicado.</p>',
  '<h2>¿Qué cambió con la SNAT/2026/00084?</h2>',
  '<p>Derogó la SNAT/2024/000121.</p>',
  '<table><tr><td>Antes</td><td>Ahora</td></tr></table>',
  '<h2>¿Qué obligaciones no deben darse por eliminadas?</h2>',
  '<ul><li>Identificación del emisor</li><li>Conservación de soportes</li></ul>',
  '<h2>Preguntas frecuentes</h2>',
  '<p>¿Desde cuándo está vigente? Desde el 12 de agosto.</p>',
].join('\n');

const borrador = [
  '<h1>Sistema de facturación homologado</h1>',
  '<p>Otro texto que reemplazaría el artículo.</p>',
  '<h2>¿Qué cambió con la SNAT/2026/00084?</h2>',
  '<p>Versión reescrita que no debe entrar.</p>',
  '<h2>Medios digitales y máquinas fiscales</h2>',
  '<p>La 00093 admite medios electrónicos y máquinas fiscales.</p>',
  '<h3>Contingencias</h3>',
  '<p>Por electricidad, conectividad o fallas técnicas.</p>',
  '<h2>Comprobantes de retención</h2>',
  '<p>Quién los emite y cuándo.</p>',
].join('\n');

test('solo entran las secciones que el artículo no tenía', () => {
  const r = mezclarSecciones(publicado, borrador);
  assert.equal(r.anadidas.length, 2);
  assert.ok(r.anadidas.includes('medios digitales y maquinas fiscales'));
  assert.ok(r.anadidas.includes('comprobantes de retencion'));
  assert.equal(r.descartadas, 1, 'la sección repetida se descarta');
});

test('el artículo publicado sobrevive intacto y crece', () => {
  const r = mezclarSecciones(publicado, borrador);
  for (const trozo of [
    '<h2>¿Qué cambió con la SNAT/2026/00084?</h2>',
    '<table><tr><td>Antes</td><td>Ahora</td></tr></table>',
    '<ul><li>Identificación del emisor</li><li>Conservación de soportes</li></ul>',
    '¿Desde cuándo está vigente? Desde el 12 de agosto.',
  ]) {
    assert.ok(r.html.includes(trozo), `falta en el resultado: ${trozo}`);
  }
  assert.ok(r.html.length > publicado.length, 'el resultado tiene que crecer');
  assert.ok(!r.html.includes('Otro texto que reemplazaría el artículo'), 'el texto nuevo que reemplaza no entra');
});

test('las secciones nuevas van antes de las preguntas frecuentes', () => {
  const r = mezclarSecciones(publicado, borrador);
  const iRetencion = r.html.indexOf('Comprobantes de retención');
  const iFaq = r.html.indexOf('Preguntas frecuentes');
  assert.ok(iRetencion > 0 && iFaq > 0 && iRetencion < iFaq, 'deben quedar antes de la FAQ');
});

test('sin secciones nuevas no se toca el original', () => {
  const r = mezclarSecciones(publicado, '<h2>¿Qué cambió con la SNAT/2026/00084?</h2><p>igual</p>');
  assert.deepEqual(r.anadidas, []);
  assert.equal(r.html, publicado);
});

/**
 * Regresión PA del 30-11-2026.
 *
 * El cuerpo fusionado es un cuerpo VIVO: no lleva `<h1>` (lo imprime el tema) ni
 * la ficha `ie-num` (armazón de una pieza nueva). Evaluarlo con las reglas del
 * artículo nuevo lo tumba siempre en «debe haber exactamente un H1 (hay 0)» y
 * compañía, y se pierden los tres intentos aunque el artículo del modelo esté
 * bien. Por eso el ciclo conserva la evaluación del artículo del modelo y del
 * anexo solo comprueba que no pierda nada.
 */
test('el cuerpo fusionado no es un artículo nuevo: no lleva H1 ni ficha', () => {
  const r = mezclarSecciones(publicado, borrador);
  assert.equal(/<h1\b/i.test(r.html), false, 'el H1 del borrador no entra al cuerpo vivo');
  assert.equal(/ie-num/.test(r.html), false, 'la ficha es del armazón, no del cuerpo vivo');

  const meta = {
    title: 'Validar factura electrónica en Panamá: guía oficial paso a paso',
    metaDescription:
      'Aprende a validar una factura electrónica en Panamá con el CUFE o el QR del CAFE en la DGI y qué revisar antes de aplicar el crédito fiscal de ITBMS.',
    slug: 'validar-factura-electronica-en-panama',
    primaryKeyword: 'validar factura electronica panama',
    secondaryKeywords: ['cufe', 'cafe', 'dgi'],
  };
  const v = validateDraft(r.html, meta, { host: 'blog.alegra.com', pathPrefix: '/panama/' }, DEFAULT_RULES);
  assert.equal(v.ok, false);
  assert.ok(
    v.errors.some((e) => /exactamente un H1/.test(e)),
    `la compuerta del armazón tiene que fallar sobre el cuerpo vivo: ${v.errors.join(' | ')}`,
  );
});
