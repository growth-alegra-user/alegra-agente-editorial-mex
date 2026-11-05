/**
 * Detector de URLs rojas.
 *
 * Lo que se prueba aquí es la clasificación, que es donde se decide si un aviso
 * es útil o ruido. Un 403 del SENIAT no es una página rota, y un 301 a la misma
 * URL tampoco.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { agruparPorUrl, aReparar, buscarRota, clasificar, resumen, tablaMarkdown, type ChequeoUrl } from '../src/jobs/urlsRojas.ts';

const rota: ChequeoUrl = { url: 'https://blog.alegra.com/ve/x', impresiones: 900_000, clics: 6000, estado: 'rota', http: 404 };
const sana: ChequeoUrl = { url: 'https://blog.alegra.com/ve/y', impresiones: 5000, clics: 50, estado: 'ok', http: 200 };
const redir: ChequeoUrl = { url: 'https://blog.alegra.com/ve/z', impresiones: 100, clics: 1, estado: 'redirigida', http: 301, destino: 'https://blog.alegra.com/ve/z-2' };
const sucia: ChequeoUrl = { url: 'https://blog.alegra.com/ve/w', impresiones: 0, clics: 0, estado: 'indeterminada', http: 403 };

test('404 y 410 son rota; 403 no', () => {
  assert.equal(clasificar(404, 'https://x/a'), 'rota');
  assert.equal(clasificar(410, 'https://x/a'), 'rota');
  assert.equal(clasificar(403, 'https://x/a'), 'indeterminada', 'el SENIAT responde 403 y no está roto');
  assert.equal(clasificar(0, 'https://x/a'), 'indeterminada');
  assert.equal(clasificar(503, 'https://x/a'), 'indeterminada');
});

test('una redirección a la misma URL no es un problema', () => {
  assert.equal(clasificar(301, 'https://x/a', 'https://x/a/'), 'ok');
  assert.equal(clasificar(301, 'https://x/a', 'https://x/a'), 'ok');
  assert.equal(clasificar(301, 'https://x/a', 'https://x/b'), 'redirigida');
});

test('agrupa page×query por URL y ordena por impresiones', () => {
  const filas = agruparPorUrl([
    { url: 'https://x/a', impresiones: 10, clics: 1 },
    { url: 'https://x/a/', impresiones: 25, clics: 2 },
    { url: 'https://x/b', impresiones: 40, clics: 3 },
  ]);
  assert.equal(filas.length, 2);
  assert.equal(filas[0]?.url, 'https://x/b');
  const a = filas.find((f) => f.url.startsWith('https://x/a'))!;
  assert.equal(a.impresiones, 35);
  assert.equal(a.clics, 3);
});

test('las anclas de una misma página no cuentan como URLs distintas', () => {
  const filas = agruparPorUrl([
    { url: 'https://x/a', impresiones: 100, clics: 1 },
    { url: 'https://x/a/#preguntas-frecuentes', impresiones: 40, clics: 0 },
    { url: 'https://x/a/#errores-comunes', impresiones: 30, clics: 0 },
  ]);
  assert.equal(filas.length, 1, 'la página rota del RIF aparecía siete veces');
  assert.equal(filas[0]?.impresiones, 170);
  assert.equal(filas[0]?.url, 'https://x/a');
});

test('el resumen solo cuenta como riesgo las rotas', () => {
  const r = resumen([rota, sana, redir, sucia]);
  assert.equal(r.rotas, 1);
  assert.equal(r.redirigidas, 1);
  assert.equal(r.indeterminadas, 1);
  assert.equal(r.impresionesEnRiesgo, 900_000, 'los 403 no inflan la cifra');
});

test('a reparar pone las rotas primero, por impresiones', () => {
  const orden = aReparar([sana, redir, rota]);
  assert.deepEqual(orden.map((c) => c.estado), ['rota', 'redirigida']);
});

test('la tabla nombra el estado y el destino', () => {
  const md = tablaMarkdown([rota, redir], 5);
  assert.match(md, /rota/);
  assert.match(md, /z-2/);
});

test('solo los mercados donde el portal rechaza llevan noVerificable', () => {
  const leer = (m: string) =>
    JSON.parse(readFileSync(new URL(`../config/official-sources/${m}.json`, import.meta.url), 'utf8')) as Array<{
      id: string;
      noVerificable?: boolean;
    }>;
  const ve = leer('ve');
  assert.equal(ve.find((s) => s.id === 'seniat')?.noVerificable, true, 'Venezuela cita al SENIAT declarando la limitación');
  for (const m of ['mx', 'pa']) {
    assert.equal(leer(m).some((s) => s.noVerificable), false, `${m} no puede citar fuentes sin comprobarlas`);
  }
});

test('encuentra la rota sin depender de ningún archivo previo', async () => {
  const paginas = [
    { url: 'https://x/sana', impresiones: 900_000, clics: 10 },
    { url: 'https://x/como-renovar-el-rif', impresiones: 500_000, clics: 10, consulta: 'seniat rif' },
  ];
  const r = await buscarRota(paginas, {
    comprobar: async (u) => ({ http: u.includes('como-renovar') ? 404 : 200 }),
  });
  assert.equal(r?.rotas, 1);
  assert.equal(r?.restauracion?.slug, 'como-renovar-el-rif');
  assert.equal(r?.restauracion?.consulta, 'seniat rif');
});

test('un 403 no dispara restauración', async () => {
  const r = await buscarRota([{ url: 'https://x/a', impresiones: 9000, clics: 1 }], {
    comprobar: async () => ({ http: 403 }),
  });
  assert.equal(r?.restauracion, null);
});

test('una página sin historial no se comprueba', async () => {
  const r = await buscarRota([{ url: 'https://x/a', impresiones: 10, clics: 1 }], {
    comprobar: async () => ({ http: 404 }),
  });
  assert.equal(r, null);
});
