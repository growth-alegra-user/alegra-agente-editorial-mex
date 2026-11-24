/**
 * Lo que el agente publica tiene que estar bien escrito y no debe bloqueare
 * por cosas que no son duplicados.
 *
 * Dos casos reales, los dos de esta semana:
 *  - MX publicó «Errores en tu catalogo de cuentas sat…» con 5/5 críticos
 *    aprobados: nadie miraba tildes ni siglas.
 *  - VE se quedó tres días sin artículo de «libro mayor» porque una ficha del
 *    glosario ocupaba el slug.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { revisarTildes } from '../src/drafts/ortografia.ts';
import { evaluarPuertas } from '../src/drafts/puertas.ts';
import { esFichaDeGlosario } from '../src/drafts/wp-draft.ts';

test('el título real que se publicó sin tilde habría sido rechazado', () => {
  const avisos = revisarTildes('Errores en tu catalogo de cuentas sat que complican el cierre contable', 'título SEO');
  const palabras = avisos.map((a) => `${a.palabra}→${a.sugerencia}`);
  assert.ok(palabras.includes('catalogo→catálogo'), `avisos: ${palabras.join(', ')}`);
  assert.ok(palabras.includes('sat→SAT'), `avisos: ${palabras.join(', ')}`);
});

test('un título correcto no genera ningún aviso', () => {
  assert.deepEqual(revisarTildes('Catálogo de cuentas SAT: errores que complican tu cierre contable', 'título'), []);
  assert.deepEqual(revisarTildes('Información fiscal: qué cambió y cómo revisarlo', 'título'), []);
});

test('las palabras ambiguas no se marcan: la puerta no puede volverse ruido', () => {
  // «esta» (demostrativo) no es «está»; «mas» no es «más»; «solo» ya no lleva tilde.
  for (const texto of ['Esta guía explica todo', 'Quiero mas información, solo eso', 'El régimen es este']) {
    const avisos = revisarTildes(texto);
    assert.equal(avisos.some((a) => a.palabra === 'esta' || a.palabra === 'mas' || a.palabra === 'solo'), false, texto);
  }
});

test('las URLs no se confunden con palabras sin tilde', () => {
  const avisos = revisarTildes('<p>Consulta en <a href="https://sat.gob.mx/catalogo/informacion">el portal</a>.</p>');
  assert.equal(avisos.length, 0, JSON.stringify(avisos));
});

test('la puerta bloquea por ortografía en el título y avisa por el cuerpo', () => {
  const html =
    '<h1>Catalogo de cuentas SAT: qué revisar</h1>' +
    '<p>Un catalogo de cuentas ordena la contabilidad de tu empresa y evita errores al cierre del ejercicio.</p>';
  const salida = evaluarPuertas({
    html,
    h1: 'Catalogo de cuentas SAT: qué revisar',
    metaTitulo: 'Catalogo de cuentas SAT: guía práctica',
    metaDescripcion: 'Revisa tu catalogo de cuentas SAT antes del cierre y evita errores de clasificación.',
    keyword: 'catalogo de cuentas',
  });
  assert.ok(
    salida.bloqueantes.some((b) => b.includes('ortografía')),
    `bloqueantes: ${salida.bloqueantes.join(' | ')}`,
  );
  assert.ok(salida.avisos.some((a) => a.includes('cuerpo')), `avisos: ${salida.avisos.join(' | ')}`);
});

test('una ficha de glosario no bloquea la creación del artículo', () => {
  assert.equal(esFichaDeGlosario({ type: 'glosario' }), true);
  assert.equal(esFichaDeGlosario({ type: 'posts' }), false);
});
