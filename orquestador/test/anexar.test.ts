/**
 * Anexar no puede perder nada: el artículo publicado entra literal y solo se le
 * suman las secciones que no tenía. Es la garantía que hacía imposible la
 * reescritura de Venezuela (54 bloques protegidos borrados en cada intento).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { mezclarSecciones } from '../src/drafts/anexar.ts';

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
