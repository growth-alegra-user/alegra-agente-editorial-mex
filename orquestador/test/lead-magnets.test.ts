/**
 * El agente no puede prometer una descarga que no existe, pero tampoco puede
 * quedarse callado: propone la herramienta y la deja en un backlog.
 */

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { guardarPropuesta, leerPropuestas, lineaPropuesta } from '../src/editorial/lead-magnets.ts';

test('una propuesta se guarda, no se duplica y cuenta las veces que insiste', () => {
  const root = mkdtempSync(join(tmpdir(), 'lm-'));
  const propuesta = {
    nombre: 'Calculadora de ITBMS para pymes',
    tipo: 'calculadora',
    resuelve: 'calcular ITBMS cobrado y pagado',
    consulta: 'itbms panama',
  };

  const primera = guardarPropuesta(root, 'pa', propuesta);
  assert.equal(primera.repetida, false);
  assert.equal(primera.guardada.veces, 1);

  const segunda = guardarPropuesta(root, 'pa', propuesta);
  assert.equal(segunda.repetida, true);
  assert.equal(segunda.guardada.veces, 2);

  const todas = leerPropuestas(root, 'pa');
  assert.equal(todas.length, 1, 'no se duplica por el mismo nombre');
  assert.match(lineaPropuesta(todas[0]!), /pedida 2 veces/);

  const guardado = JSON.parse(readFileSync(join(root, 'data', 'lead-magnets', 'pa.json'), 'utf8')) as unknown[];
  assert.equal(guardado.length, 1);
});

test('los catálogos de herramientas de Panamá y Venezuela existen y traen su hub de recursos', () => {
  for (const mercado of ['pa', 've']) {
    const cat = JSON.parse(readFileSync(`config/tools/${mercado}.json`, 'utf8')) as Array<{ id: string; url: string }>;
    assert.ok(cat.length >= 1, `${mercado}: catálogo vacío`);
    assert.ok(cat.every((t) => t.url.startsWith('https://blog.alegra.com/')), `${mercado}: URL fuera del blog`);
  }
});

test('el catálogo de México cubre las herramientas del hub', () => {
  const cat = JSON.parse(readFileSync('config/tools/mx.json', 'utf8')) as Array<{ id: string; fitFor: string[] }>;
  assert.ok(cat.length >= 10, `esperaba las 11 del hub, hay ${cat.length}`);
  assert.ok(cat.every((t) => t.fitFor.length >= 3), 'cada herramienta necesita con qué emparejarse');
  const ids = cat.map((t) => t.id);
  for (const id of ['verifica-rfc', 'calculadora-isr', 'calculadora-iva', 'verificador-cfdi40', 'calculadora-ptu']) {
    assert.ok(ids.includes(id), `falta ${id}`);
  }
});
