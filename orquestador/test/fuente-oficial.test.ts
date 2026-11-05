/**
 * La fuente oficial la pone el sistema.
 *
 * México, 6-nov: tres intentos fallidos por «fuente_oficial» (MUST_COVER). El
 * modelo recibe la URL verificada y no la enlaza, porque además tiene prohibido
 * inventar enlaces externos. Un dato verificado no es redacción: se inyecta.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gateCompletitud, matrizCobertura } from '../src/jobs/completitud.ts';
import { fuentesOficiales } from '../src/drafts/html.ts';

const articulo = '<h2>Qué es</h2><p>Texto de la guía fiscal con la explicación del trámite.</p>';
const sat = { url: 'https://www.sat.gob.mx/consultas/21995/conoce-los-cambios-del-cfdi-4.0', title: 'SAT — CFDI 4.0' };

test('una guía fiscal sin fuente oficial no pasa la matriz', () => {
  const r = gateCompletitud(articulo, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx'));
  assert.equal(r.aprobado, false);
  assert.ok(r.faltantes.some((f) => f.id === 'fuente_oficial'));
});

test('el bloque de fuente oficial la satisface sin tocar la redacción', () => {
  const html = `${articulo}\n${fuentesOficiales([sat])}`;
  const r = gateCompletitud(html, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx'));
  assert.equal(r.faltantes.some((f) => f.id === 'fuente_oficial'), false, 'la matriz la da por cubierta');
  assert.match(html, /href="https:\/\/www\.sat\.gob\.mx/);
});

test('el bloque escapa el título y no inventa dominios', () => {
  const html = fuentesOficiales([{ url: 'https://www.sat.gob.mx/x', title: 'SAT — <CFDI> & "guía"' }]);
  assert.match(html, /&lt;CFDI&gt;/);
  assert.match(html, /Fundamentos|Fuente oficial/);
});
