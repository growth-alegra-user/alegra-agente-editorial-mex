/**
 * Piso de producción: si no hay hueco claro (500 impresiones, fuera del top 15),
 * el segundo peldaño tiene que encontrar consultas que el primero ignora. Sin
 * esto, un mercado con 300 impresiones sin URL propia cerraba el día en blanco.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { huecosDeContenido } from '../src/jobs/pareto.ts';

const filas = [
  { query: 'hueco grande', page: 'https://blog.alegra.com/panama/otra/', impressions: 900, clicks: 4, position: 18 },
  { query: 'tiro al arco', page: 'https://blog.alegra.com/panama/otra/', impressions: 320, clicks: 6, position: 9 },
  { query: 'sin demanda', page: 'https://blog.alegra.com/panama/otra/', impressions: 40, clicks: 0, position: 30 },
];

test('el primer peldaño solo ve el hueco claro', () => {
  const uno: Array<{ consulta: string }> = huecosDeContenido(filas as never, { minimoImpresiones: 500, desdePosicion: 15, top: 6 });
  assert.deepEqual(uno.map((h) => h.consulta), ['hueco grande']);
});

test('el segundo peldaño rescata la consulta que el primero descarta', () => {
  const dos: Array<{ consulta: string }> = huecosDeContenido(filas as never, { minimoImpresiones: 250, desdePosicion: 8, top: 6 });
  const consultas = dos.map((h) => h.consulta).sort();
  assert.deepEqual(consultas, ['hueco grande', 'tiro al arco']);
  assert.ok(!consultas.includes('sin demanda'), 'con 40 impresiones no se escribe');
});
