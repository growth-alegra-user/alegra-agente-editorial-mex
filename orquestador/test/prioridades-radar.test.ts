/**
 * El contrato con el radar de Codex.
 *
 * Codex decide qué temas son noticia y los escribe en `<mercado>.radar.json`.
 * El orquestador decide qué hacer. Estas pruebas fijan las dos garantías:
 *  - el archivo curado a mano nunca se degrada por lo que escriba el radar;
 *  - el radar no puede colar un titular como norma validada.
 */

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { cargarPrioridades, prioridadQueManda, type Prioridad } from '../src/editorial/prioridades.ts';
import { validarPrioridades } from '../src/editorial/validar-prioridades.ts';

const PREFIJO = 'https://blog.alegra.com/venezuela/';

const curada = {
  id: 've-curada',
  semaforo: 'rojo',
  accion: 'intervenir',
  noCrear: true,
  url: `${PREFIJO}sistema-de-facturacion-homologado-por-el-seniat/`,
  tema: 'facturación electrónica y homologación',
  consultas: ['facturacion electronica venezuela'],
  validacion: {
    estado: 'validada',
    motivo: 'Leído el ejemplar de la Gaceta 43.484.',
    hechos: [{ dato: 'Dos medios de emisión y libre elección', articulo: 'Art. 4' }],
  },
};

const delRadarMismoTema = {
  id: 've-radar-factura',
  semaforo: 'amarillo',
  accion: 'intervenir',
  url: `${PREFIJO}sistema-de-facturacion-homologado-por-el-seniat/`,
  tema: 'facturación electrónica y homologación',
  consultas: ['facturacion electronica'],
  validacion: { estado: 'pendiente', motivo: 'Titular del sumario, sin leer el texto.' },
};

const delRadarNuevo = {
  id: 've-radar-nuevo',
  semaforo: 'amarillo',
  accion: 'crear',
  tema: 'nuevo calendario de retenciones',
  consultas: ['calendario de retenciones 2027'],
  validacion: { estado: 'pendiente', motivo: 'Novedad detectada, pendiente de fuente.' },
};

const preparar = (curadas: unknown[], radar: unknown[]): string => {
  const dir = mkdtempSync(join(tmpdir(), 'prio-'));
  mkdirSync(join(dir, 'prioridades'), { recursive: true });
  writeFileSync(join(dir, 'prioridades', 've.json'), JSON.stringify({ items: curadas }), 'utf8');
  if (radar.length > 0) {
    writeFileSync(join(dir, 'prioridades', 've.radar.json'), JSON.stringify({ items: radar }), 'utf8');
  }
  return dir;
};

test('el tema curado gana y el radar no lo degrada', () => {
  const dir = preparar([curada], [delRadarMismoTema, delRadarNuevo]);
  const items = cargarPrioridades(dir, 've');
  assert.equal(items.length, 2, 'el duplicado por tema se descarta');
  const factura = items.find((p) => p.id === 've-curada');
  assert.ok(factura, 'debe quedar la versión curada');
  assert.equal(factura?.validacion.estado, 'validada', 'la validación curada no se pierde');
  assert.ok(items.some((p) => p.id === 've-radar-nuevo'), 'los temas nuevos del radar entran');
});

test('sin archivo de radar el mercado sigue funcionando igual', () => {
  const dir = preparar([curada], []);
  assert.deepEqual(cargarPrioridades(dir, 've').map((p) => p.id), ['ve-curada']);
});

test('un radar que se declara «validada» sin hechos se rechaza', () => {
  const problemas = validarPrioridades(
    [
      {
        id: 've-radar-tramposo',
        semaforo: 'rojo',
        accion: 'intervenir',
        url: `${PREFIJO}algo/`,
        tema: 'una novedad inventada',
        consultas: ['una consulta larga'],
        validacion: { estado: 'validada', motivo: 'Porque lo dijo un despacho.' },
      },
    ],
    PREFIJO,
  );
  assert.ok(problemas.some((p) => p.error.includes('sin hechos')), JSON.stringify(problemas));
});

test('un hecho sin artículo tampoco pasa', () => {
  const problemas = validarPrioridades(
    [
      {
        ...curada,
        id: 've-sin-articulo',
        validacion: { estado: 'validada', motivo: 'Leído, pero sin detalle.', hechos: [{ dato: 'Algo importante que dice la norma' }] },
      },
    ],
    PREFIJO,
  );
  assert.ok(problemas.some((p) => p.error.includes('falta el artículo')), JSON.stringify(problemas));
});

test('una URL de otro mercado o una consulta de una palabra se rechazan', () => {
  const problemas = validarPrioridades(
    [
      { ...delRadarNuevo, id: 've-url-ajena', accion: 'intervenir', url: 'https://blog.alegra.com/mexico/algo/' },
      { ...delRadarNuevo, id: 've-consulta-corta', consultas: ['rif'] },
    ],
    PREFIJO,
  );
  assert.ok(problemas.some((p) => p.error.includes('no es del mercado')), JSON.stringify(problemas));
  assert.ok(problemas.some((p) => p.error.includes('consulta demasiado corta')), JSON.stringify(problemas));
});

test('las prioridades reales de Venezuela y el radar vacío pasan la aduana', () => {
  assert.deepEqual(validarPrioridades(cargarPrioridades('config/editorial', 've'), PREFIJO), []);
});

test('el radar manda: gana el rojo, se ignoran mantener y crear, y no se repite', () => {
  const items = ([
    { ...delRadarNuevo, id: 've-verde', semaforo: 'verde' as const, accion: 'intervenir' as const, url: `${PREFIJO}a/`, consultas: ['consulta verde larga'] },
    { ...delRadarNuevo, id: 've-rojo', semaforo: 'rojo' as const, accion: 'intervenir' as const, url: `${PREFIJO}b/`, consultas: ['consulta roja larga'] },
    { ...delRadarNuevo, id: 've-amarillo', semaforo: 'amarillo' as const, accion: 'intervenir' as const, url: `${PREFIJO}c/`, consultas: ['consulta amarilla larga'] },
    { ...delRadarNuevo, id: 've-mantener', semaforo: 'rojo' as const, accion: 'mantener' as const, url: `${PREFIJO}d/`, consultas: ['consulta mantener'] },
    { ...delRadarNuevo, id: 've-crear', semaforo: 'rojo' as const, accion: 'crear' as const, consultas: ['consulta crear larga'], url: undefined },
  ] as unknown) as Prioridad[];
  const eleccion = prioridadQueManda(items, () => false);
  assert.equal(eleccion?.id, 've-rojo', 'el rojo de intervención manda');

  const sinElRojo = prioridadQueManda(items, (c) => c === 'consulta roja larga');
  assert.equal(sinElRojo?.id, 've-amarillo', 'si el rojo ya se trabajó, pasa el amarillo');

  assert.equal(prioridadQueManda(items, () => true), null, 'con todo trabajado no fuerza nada');
});

test('un radar inválido no llega al prompt: sus items se descartan uno a uno', () => {
  const dir = preparar([curada], [
    { ...delRadarNuevo, id: 've-bueno' },
    // «validada» sin hechos y URL de otro mercado: no debe pasar
    { ...delRadarNuevo, id: 've-tramposo', validacion: { estado: 'validada', motivo: 'porque sí lo dice un despacho' } },
    { ...delRadarNuevo, id: 've-url-ajena', accion: 'intervenir', url: 'https://blog.alegra.com/mexico/x/' },
  ]);
  const items = cargarPrioridades(dir, 've', PREFIJO);
  const ids = items.map((p) => p.id);
  assert.ok(ids.includes('ve-curada'));
  assert.ok(ids.includes('ve-bueno'), 'el item válido entra');
  assert.equal(ids.includes('ve-tramposo'), false, 'el «validada» inventado no entra');
  assert.equal(ids.includes('ve-url-ajena'), false, 'la URL de otro mercado no entra');
});
