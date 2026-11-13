import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gateCompletitud, matrizCobertura, sujetosObligados } from '../src/jobs/completitud.ts';

/**
 * «Aplicabilidad» = a quién le toca. Estas pruebas separan un artículo que
 * identifica a los sujetos obligados de otro que solo dice «es obligatorio».
 */

test('aplicabilidad: «es obligatorio» sin sujeto no cuenta', () => {
  const html = '<p>El libro diario es obligatorio y su omisión genera sanciones.</p>';
  assert.equal(sujetosObligados(html), false);
});

test('aplicabilidad: sujeto y obligación en la misma frase sí cuenta', () => {
  const html = '<p>Los comerciantes y las sociedades mercantiles deben llevar el libro diario.</p>';
  assert.equal(sujetosObligados(html), true);
});

test('aplicabilidad: sujeto genérico con «debe» cuenta', () => {
  assert.equal(sujetosObligados('<p>Toda empresa debe llevarlo desde su primer ejercicio fiscal.</p>'), true);
});

test('aplicabilidad: «Alegra ayuda a las empresas» no cuenta (empresa incidental)', () => {
  const html = '<p>Alegra ayuda a las empresas a llevar su contabilidad sin hojas de cálculo.</p>';
  assert.equal(sujetosObligados(html), false);
});

test('aplicabilidad: identificar al sujeto por exclusión cuenta', () => {
  assert.equal(sujetosObligados('<p>No aplica a personas naturales sin actividad económica.</p>'), true);
});

test('aplicabilidad: «es obligatorio para todos» no cuenta', () => {
  assert.equal(sujetosObligados('<p>Es obligatorio para todos.</p>'), false);
});

test('aplicabilidad: otra forma de nombrar al obligado cuenta', () => {
  assert.equal(sujetosObligados('<p>La providencia exige el registro a los sujetos pasivos especiales.</p>'), true);
});

test('aplicabilidad: sujeto y obligación en frases distintas no cuenta', () => {
  const html = '<p>Los sujetos pasivos especiales están en el artículo 5.</p><p>El libro diario es obligatorio.</p>';
  assert.equal(sujetosObligados(html), false);
});

test('aplicabilidad: otro sujeto obligado, control positivo', () => {
  assert.equal(sujetosObligados('<p>Los contribuyentes deben conservar los libros por diez años.</p>'), true);
});

test('aplicabilidad: la matriz CONCEPT_GUIDE la exige y la reporta como falta', () => {
  const matriz = matrizCobertura('CONCEPT_GUIDE', 've');
  const sinSujeto = gateCompletitud(
    '<h2>Qué es</h2><p>El libro diario es obligatorio y se sanciona su omisión.</p>' +
      '<p>Es un registro cronológico que consiste en anotar cada operación.</p>' +
      '<p>Por ejemplo, una venta al contado se anota en el debe.</p>' +
      '<a href="https://seniat.gob.ve/">SENIAT</a>',
    matriz,
  );
  assert.ok(sinSujeto.faltantes.some((f) => f.id === 'aplicabilidad'), 'debe faltar aplicabilidad');
  assert.equal(sinSujeto.aprobado, false);

  const conSujeto = gateCompletitud(
    '<h2>Qué es</h2><p>El libro diario es un registro cronológico que consiste en anotar cada operación del negocio con su fecha, su cuenta deudora y su cuenta acreedora, de modo que al final del período las cuentas reflejen lo que de verdad pasó en la empresa.</p>' +
      '<p>Los comerciantes y las sociedades mercantiles deben llevarlo desde su primer ejercicio.</p>' +
      '<p>Por ejemplo, una venta al contado se anota en el debe.</p>' +
      '<ul><li>Fecha de la operación</li><li>Cuenta que recibe</li><li>Cuenta que entrega</li></ul>' +
      '<a href="https://seniat.gob.ve/">SENIAT</a>',
    matriz,
  );
  assert.ok(!conSujeto.faltantes.some((f) => f.id === 'aplicabilidad'), 'no debe faltar aplicabilidad');
  assert.equal(conSujeto.aprobado, true);
});
