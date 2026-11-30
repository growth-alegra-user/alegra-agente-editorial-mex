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
  // Los otros mercados pueden tener sus propias prioridades, pero ninguna de
  // Venezuela: eso es lo que se comprueba aquí.
  for (const mercado of ['mx', 'pa']) {
    const suyas = cargarPrioridades('config/editorial', mercado).map((p) => p.url);
    for (const url of urls) {
      assert.ok(!suyas.includes(url), `${mercado} heredó una prioridad de Venezuela: ${url}`);
    }
  }
});

test('la SNAT/2026/00093 queda validada con sus hechos y con lo que no dice', () => {
  const p = ve.find((x) => x.novedad?.providencia === 'SNAT/2026/00093')!;
  assert.ok(p, 'falta la prioridad de facturación');
  assert.equal(p.semaforo, 'rojo');
  assert.equal(p.accion, 'intervenir');
  assert.equal(p.noCrear, true, 'no debe permitir crear otra URL');
  assert.equal(p.validacion.estado, 'validada');
  assert.match(p.validacion.motivo, /43\.484/);
  assert.equal(p.validacion.archivo, 'reglamentacion/ve/README.md');
  assert.ok((p.validacion.hechos ?? []).length >= 8, 'los hechos verificados viajan al prompt');
  assert.ok(p.validacion.hechos?.some((h) => /180 días/.test(h.dato) && /Octava/.test(h.articulo ?? '')));
  assert.ok(p.validacion.noDice?.some((n) => /00084/.test(n)), 'debe advertir que no menciona la 00084');
  assert.ok(p.incorporar?.includes('comprobantes de retención'));
});

test('la SNAT/2026/00099 queda validada con su vigencia y su derogatoria', () => {
  const p = ve.find((x) => x.novedad?.providencia === 'SNAT/2026/00099')!;
  assert.equal(p.validacion.estado, 'validada');
  const vigencia = p.validacion.hechos?.find((h) => /1 de noviembre|primero de noviembre/i.test(h.dato));
  assert.ok(vigencia, 'falta el hecho de la vigencia');
  assert.equal(vigencia?.articulo, 'Art. 18');
  assert.ok(p.validacion.hechos?.some((h) => /SNAT\/2023\/00005/.test(h.dato)));
  assert.ok(p.validacion.noDice?.some((n) => /notificado/.test(n)));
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

test('el bloque del prompt lleva los hechos con su artículo y lo que no se le atribuye', () => {
  const factura = ve.find((x) => x.novedad?.providencia === 'SNAT/2026/00093')!;
  const b = bloquePrioridades(factura, 've');
  assert.match(b, /PRIORIDAD EDITORIAL DE VE/);
  assert.match(b, /semáforo rojo/);
  assert.match(b, /FUENTE LEÍDA Y VALIDADA/);
  assert.match(b, /Art\. 4/);
  assert.match(b, /180 días continuos/);
  assert.match(b, /NO se le atribuye a esta norma/);
  assert.match(b, /00084/);
  assert.match(b, /no lo escribas como obligación ni como plazo/);
  assert.match(b, /No se crea una URL nueva/);
  assert.match(b, /sistema-de-facturacion-homologado-por-el-seniat/);
});

test('mientras una prioridad siga pendiente, el bloque prohíbe los datos exactos', () => {
  const pendiente = {
    ...ve[0]!,
    validacion: { estado: 'pendiente' as const, motivo: 'Falta el ejemplar de la Gaceta.' },
  };
  const b = bloquePrioridades(pendiente, 've');
  assert.match(b, /VALIDACIÓN: PENDIENTE/);
  assert.match(b, /NO escribas el número de Gaceta como confirmado/);
  assert.equal(/FUENTE LEÍDA Y VALIDADA/.test(b), false);
});

test('las prioridades aparecen en el aviso sin acción', () => {
  const lineas = prioridadesAlAviso(ve);
  assert.equal(lineas.length, 3);
  assert.ok(lineas.some((l) => l.includes('ROJO') && l.includes('intervenir')));
  assert.ok(lineas.every((l) => !l.includes('validación pendiente')), 'las tres están validadas');

  const pendientes = prioridadesAlAviso([
    { ...ve[0]!, validacion: { estado: 'pendiente' as const, motivo: 'falta la Gaceta' } },
  ]);
  assert.ok(pendientes[0]?.includes('validación pendiente'));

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
    cuando: new Date('2026-11-24T07:19:00Z'),
    pipeline: 'pipeline IE VE',
  });
  assert.match(aviso, /Prioridades editoriales:/);
  assert.match(aviso, /sistema-de-facturacion-homologado-por-el-seniat/);
});
