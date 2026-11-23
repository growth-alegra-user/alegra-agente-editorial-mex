/**
 * Las prioridades de Venezuela tienen que hacer tres cosas y ninguna más:
 *  - entrar en la corrida sin inventar demanda,
 *  - impedir que se abra una URL nueva sobre un tema que ya tiene dueño,
 *  - impedir que se afirmen datos que todavía no se validaron en la Gaceta.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bloquePrioridades, cargarPrioridades, prioridadParaTema, prioridadesAlAviso } from '../src/editorial/prioridades.ts';
import { avisoSinAccion } from '../src/notify/aviso.ts';

const ve = cargarPrioridades('config/editorial', 've');

test('Venezuela carga sus tres prioridades y los demás mercados no heredan nada', () => {
  assert.equal(ve.length, 3);
  const urls = ve.map((p) => p.url);
  assert.ok(urls.includes('https://blog.alegra.com/venezuela/sistema-de-facturacion-homologado-por-el-seniat/'));
  assert.ok(urls.includes('https://blog.alegra.com/venezuela/calendario-seniat-para-sujetos-pasivos-especiales/'));
  assert.ok(urls.includes('https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat/'));
  assert.equal(cargarPrioridades('config/editorial', 'mx').length, 0);
  assert.equal(cargarPrioridades('config/editorial', 'pa').length, 0);
});

test('la SNAT/2026/00093 queda marcada como pendiente de validar en la Gaceta', () => {
  const p = ve.find((x) => x.novedad?.providencia === 'SNAT/2026/00093')!;
  assert.ok(p, 'falta la prioridad de facturación');
  assert.equal(p.semaforo, 'rojo');
  assert.equal(p.accion, 'intervenir');
  assert.equal(p.noCrear, true, 'no debe permitir crear otra URL');
  assert.equal(p.validacion.estado, 'pendiente');
  assert.match(p.validacion.motivo, /43\.484/);
  assert.ok(p.incorporar?.includes('comprobantes de retención'));
  assert.ok(p.incorporar?.some((x) => /contingencias/i.test(x)));
});

test('cada prioridad encuentra su tema y no se pega a otros artículos', () => {
  const factura = prioridadParaTema(ve, ['facturacion electronica venezuela']);
  assert.equal(factura?.novedad?.providencia, 'SNAT/2026/00093');

  const spe = prioridadParaTema(ve, ['sujetos pasivos especiales calendario']);
  assert.equal(spe?.novedad?.providencia, 'SNAT/2026/00099');

  const rif = prioridadParaTema(ve, ['rif seniat actualizar']);
  assert.equal(rif?.id, 've-rif-snat-2026-00080');

  assert.equal(prioridadParaTema(ve, ['aguinaldo en venezuela cuanto se paga']), null);
  assert.equal(prioridadParaTema(ve, ['libro mayor como llevarlo']), null);
  assert.equal(prioridadParaTema(ve, ['factura']), null, 'una palabra suelta no arrastra la prioridad');
});

test('el bloque del prompt prohíbe afirmar lo no validado y lo dice con el motivo', () => {
  const factura = ve.find((x) => x.novedad?.providencia === 'SNAT/2026/00093')!;
  const b = bloquePrioridades(factura, 've');
  assert.match(b, /PRIORIDAD EDITORIAL DE VE/);
  assert.match(b, /semáforo rojo/);
  assert.match(b, /VALIDACIÓN: PENDIENTE/);
  assert.match(b, /NO escribas el número de Gaceta como confirmado/);
  assert.match(b, /No se crea una URL nueva/);
  assert.match(b, /sistema-de-facturacion-homologado-por-el-seniat/);

  const rif = ve.find((x) => x.id === 've-rif-snat-2026-00080')!;
  const br = bloquePrioridades(rif, 've');
  assert.equal(/VALIDACIÓN: PENDIENTE/.test(br), false, 'el RIF ya está validado');
});

test('las prioridades aparecen en el aviso sin acción', () => {
  const lineas = prioridadesAlAviso(ve);
  assert.equal(lineas.length, 3);
  assert.ok(lineas.some((l) => l.includes('ROJO') && l.includes('intervenir')));
  assert.ok(lineas.some((l) => l.includes('validación pendiente')));

  const aviso = avisoSinAccion({
    mercado: 've',
    motivo: 'la consulta ganadora está sana',
    url: 'https://blog.alegra.com/venezuela/que-es-libro-mayor/',
    consulta: 'libro mayor',
    embudo: 'MANTENER',
    pendientes: [],
    novedades: [],
    prioridades: lineas,
    tokens: 0,
    tarea: 've::sin-accion',
    cuando: new Date('2026-11-19T07:19:00Z'),
    pipeline: 'pipeline IE VE',
  });
  assert.match(aviso, /Prioridades editoriales:/);
  assert.match(aviso, /sistema-de-facturacion-homologado-por-el-seniat/);
});
