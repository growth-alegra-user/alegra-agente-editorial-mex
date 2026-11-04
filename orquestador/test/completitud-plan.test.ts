/** Plan de edición, matriz de completitud, AEO estructural y postflight. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { construirPlanEdicion, instruccionesPlan, validarPlanCumplido } from '../src/drafts/planEdicion.ts';
import { inventarioActivos } from '../src/drafts/preservacion.ts';
import { aeoEstructural, gateCompletitud, matrizCobertura } from '../src/jobs/completitud.ts';
import { verificarPostflight } from '../src/drafts/postflight.ts';

const rico = [
  '<p>El CUFE es el código único de la factura electrónica en Panamá y permite verificarla ante la DGI. Aplica a los contribuyentes obligados a facturar.</p>',
  '<table><tr><th>Dato</th><th>CUFE</th></tr><tr><td>Uso</td><td>identifica</td></tr></table>',
  '<p>Fuente: <a href="https://dgi.mef.gob.pa/servicios">DGI</a></p>',
  '<ol><li>Entra al portal</li><li>Copia el CUFE</li><li>Verifica</li></ol>',
  '<ul><li>Error: RUC ausente</li><li>Error: tipo equivocado</li><li>Error: ITBMS mal calculado</li></ul>',
  '<p>Debes emitir, declarar y presentar el comprobante; vigencia 2026.</p>',
  '<h2>Preguntas frecuentes</h2><h3>¿Caduca el CUFE?</h3><p>No caduca.</p>',
  '<a href="https://blog.alegra.com/panama/factura-electronica/">interna uno</a>',
  '<a href="https://blog.alegra.com/panama/dgi/">interna dos</a>',
].join('\n');

const generico = '<p>El CUFE es importante para tu empresa.</p><h2>Cómo validar</h2><p>Ingresa al portal y sigue los pasos.</p>';

test('el plan prohíbe tocar lo protegido y lo explica', () => {
  const activos = inventarioActivos(rico);
  const plan = construirPlanEdicion({ activos, brechas: ['falta fecha de vigencia'] });
  assert.ok(plan.preserveExactly.some((p) => p.startsWith('TABLA')));
  assert.ok(plan.preserveExactly.some((p) => p.startsWith('ENLACE_OFICIAL')));
  assert.deepEqual(plan.approvedAssetRemovalIds, []);

  const texto = instruccionesPlan(plan, activos);
  assert.match(texto, /CONSERVA EXACTAMENTE/);
  assert.match(texto, /PROHIBIDO/);
  assert.match(texto, /tabla\(s\)/);
});

test('si la propuesta elimina algo fuera del plan, se bloquea', () => {
  const antes = inventarioActivos(rico);
  const despues = inventarioActivos(generico);
  const plan = construirPlanEdicion({ activos: antes, brechas: [] });
  const bloqueos = validarPlanCumplido(plan, antes, despues);
  assert.ok(bloqueos.length >= 2);
  assert.ok(bloqueos.some((b) => b.codigo === 'ASSET_REMOVAL_BLOCKED'));
});

test('el plan no puede autorizar retirar un activo protegido', () => {
  const antes = inventarioActivos(rico);
  const tabla = antes.find((a) => a.tipo === 'TABLA')!;
  const plan = { ...construirPlanEdicion({ activos: antes, brechas: [] }), approvedAssetRemovalIds: [tabla.assetId] };
  const bloqueos = validarPlanCumplido(plan, antes, inventarioActivos(generico));
  assert.ok(bloqueos.some((b) => b.codigo === 'PLAN_VIOLATION'));
});

test('una guía fiscal sin sujetos obligados, vigencia y fuente falla', () => {
  const m = matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx');
  const r = gateCompletitud(generico, m);
  assert.equal(r.aprobado, false);
  assert.ok(['INCOMPLETE_COVERAGE', 'EVIDENCE_REQUIRED', 'ASSET_REQUIRED'].includes(r.estado));
  assert.ok(r.faltantes.some((f) => f.id === 'sujetos'));
  assert.ok(r.faltantes.some((f) => f.id === 'fuente_oficial'));
});

test('el artículo rico sí pasa la matriz fiscal panameña', () => {
  const m = matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'pa');
  const r = gateCompletitud(rico, m);
  assert.equal(r.estado, 'COMPLETE');
  assert.equal(r.aprobado, true);
});

test('una comparación sin tabla falla; una guía de cálculo sin ejemplo también', () => {
  const comp = gateCompletitud('<p>Compara opciones y elige la mejor para tu empresa.</p>', matrizCobertura('COMPARISON', 'pa'));
  assert.equal(comp.aprobado, false);
  assert.ok(comp.faltantes.some((f) => f.id === 'tabla'));

  const calc = gateCompletitud('<p>Se calcula multiplicando la base por la tasa y listo.</p>', matrizCobertura('CALCULATION_GUIDE', 'mx'));
  assert.equal(calc.aprobado, false);
  assert.ok(calc.faltantes.some((f) => f.id === 'ejemplo'));
});

test('un artículo corto puede estar completo si cubre su matriz', () => {
  const corto = [
    '<p>La declaración mensual es la obligación de presentar impuestos cada mes ante el SAT y aplica a los contribuyentes, personas físicas y morales con actividad.</p>',
    '<p>Debes declarar y pagar dentro del plazo; vigencia 2026.</p>',
    '<table><tr><th>Mes</th><th>Fecha</th></tr><tr><td>Enero</td><td>17 de febrero</td></tr></table>',
    '<p>Fuente: <a href="https://www.sat.gob.mx/">SAT</a></p>',
    '<a href="https://blog.alegra.com/mexico/a">uno</a><a href="https://blog.alegra.com/mexico/b">dos</a>',
  ].join('');
  const r = gateCompletitud(corto, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx'));
  assert.equal(r.aprobado, true, JSON.stringify(r.faltantes));
});

test('AEO estructural se mide sin motores y el monitoreo queda UNAVAILABLE', () => {
  const a = aeoEstructural(rico);
  assert.ok(a.aeoStructural >= 80);
  assert.equal(a.engineMonitoring, 'UNAVAILABLE');
  const b = aeoEstructural(generico);
  assert.ok(b.aeoStructural < a.aeoStructural);
});

test('el postflight detecta activo perdido y slug cambiado', () => {
  const ok = verificarPostflight({
    antes: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
    propuesta: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
    publicado: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
  });
  assert.equal(ok.ok, true);

  const perdido = verificarPostflight({
    antes: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
    propuesta: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
    publicado: { html: generico, slug: 's', title: 'Un título suficientemente largo' },
  });
  assert.equal(perdido.ok, false);
  assert.equal(perdido.codigo, 'POSTFLIGHT_FAILED');

  const slug = verificarPostflight({
    antes: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
    propuesta: { html: rico, slug: 's', title: 'Un título suficientemente largo' },
    publicado: { html: rico, slug: 'otro', title: 'Un título suficientemente largo' },
  });
  assert.equal(slug.codigo, 'CONCURRENT_MODIFICATION');
});
