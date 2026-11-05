/**
 * Restauración de una URL muerta.
 *
 * La decisión que se prueba aquí es la que evita dos errores caros: publicar en
 * un slug distinto (y perder el historial de la página) o publicar sobre una
 * comprobación vieja (y duplicar una página que ya se arregló).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { claveDeUrl, elegirRestauracion, slugDeUrl, type EstadoUrlsRojas } from '../src/jobs/restauracion.ts';

const rif = 'https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat';

const estado = (filas: EstadoUrlsRojas['filas'], revisado = '2026-11-05T21:00:00.000Z'): EstadoUrlsRojas => ({
  market: 've',
  revisado,
  filas,
});

test('el slug sale de la ruta, sin ancla ni barra final', () => {
  assert.equal(slugDeUrl(`${rif}/`), 'como-renovar-o-actualizar-el-rif-en-seniat');
  assert.equal(slugDeUrl(`${rif}`), 'como-renovar-o-actualizar-el-rif-en-seniat');
  assert.equal(slugDeUrl(`${rif}/#preguntas-frecuentes`), 'como-renovar-o-actualizar-el-rif-en-seniat');
});

test('la clave agrupa la página con sus anclas', () => {
  assert.equal(claveDeUrl(`${rif}/#preguntas`), claveDeUrl(rif));
  assert.equal(claveDeUrl('https://blog.alegra.com/VE/x/'), 'blog.alegra.com/ve/x');
});

test('restaura la rota con más impresiones, con su consulta', () => {
  const r = elegirRestauracion(
    estado([
      { url: 'https://x/a', estado: 'ok', impresiones: 900_000, clics: 100 },
      { url: `${rif}/`, estado: 'rota', http: 404, impresiones: 1_112_879, clics: 6724, consulta: 'seniat rif' },
      { url: 'https://x/b', estado: 'rota', http: 410, impresiones: 900, clics: 3, consulta: 'otra' },
    ]),
    { hoy: new Date('2026-11-06T00:00:00.000Z') },
  );
  assert.ok(r);
  assert.equal(r.slug, 'como-renovar-o-actualizar-el-rif-en-seniat');
  assert.equal(r.consulta, 'seniat rif');
  assert.equal(r.http, 404);
  assert.equal(r.impresiones, 1_112_879);
});

test('una URL sin historial no se restaura', () => {
  const r = elegirRestauracion(
    estado([{ url: 'https://x/b', estado: 'rota', http: 404, impresiones: 40, clics: 0, consulta: 'x' }]),
    { hoy: new Date('2026-11-06T00:00:00.000Z') },
  );
  assert.equal(r, null);
});

test('una comprobación vieja no autoriza a publicar', () => {
  const r = elegirRestauracion(
    estado([{ url: rif, estado: 'rota', http: 404, impresiones: 1_000_000, clics: 1, consulta: 'rif' }], '2026-10-01T00:00:00.000Z'),
    { hoy: new Date('2026-11-06T00:00:00.000Z'), maxDias: 14 },
  );
  assert.equal(r, null, 'veinte días después puede que la página ya esté arreglada');
});

test('sin consulta usa las palabras del slug, no inventa', () => {
  const r = elegirRestauracion(
    estado([{ url: 'https://x/como-renovar-el-rif', estado: 'rota', http: 404, impresiones: 5000, clics: 5 }]),
    { hoy: new Date('2026-11-06T00:00:00.000Z') },
  );
  assert.equal(r?.consulta, 'como renovar el rif');
});

test('sin comprobación o sin filas no hay nada que restaurar', () => {
  assert.equal(elegirRestauracion(null), null);
  assert.equal(elegirRestauracion({ filas: [] }), null);
  assert.equal(elegirRestauracion({ revisado: '2026-11-05T00:00:00.000Z', filas: [] }), null);
  assert.equal(elegirRestauracion({ filas: [{ url: rif, estado: 'rota', impresiones: 9e6, clics: 1 }] }), null, 'sin fecha no se puede saber si sirve');
});
