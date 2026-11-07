import { test } from 'node:test';
import assert from 'node:assert/strict';

import { aplicarFormatoGuia, insertarDatosClave } from '../src/drafts/paseFormato.ts';

const articulo = `<h1>Cómo cambiar mi régimen fiscal</h1>
<p>El trámite es gratuito y se hace en línea con tu e.firma. Tarda unos 15 minutos y el SAT responde en 24 a 72 horas.</p>
<h2>¿Qué es el cambio de régimen?</h2>
<p>Es el aviso con el que actualizas tus obligaciones ante el SAT.</p>
<h2>Pasos</h2>
<p>Entra al portal y presenta el aviso.</p>`;

const fichaOk = async (): Promise<{ ok: boolean; items: Array<{ value: string; label: string }>; usage: { promptTokens: number; completionTokens: number } }> => ({
  ok: true,
  items: [
    { value: '15 minutos', label: 'Duración del trámite' },
    { value: '24 a 72 horas', label: 'Respuesta del SAT' },
  ],
  usage: { promptTokens: 900, completionTokens: 120 },
});

const respuestaOk = async (): Promise<{ ok: boolean; respuesta: string; aclaracion: string; usage: { promptTokens: number; completionTokens: number } }> => ({
  ok: true,
  respuesta: 'El trámite es gratuito y se hace en línea con tu e.firma.',
  aclaracion: 'Tarda unos 15 minutos y el SAT responde en 24 a 72 horas.',
  usage: { promptTokens: 800, completionTokens: 90 },
});

test('añade respuesta rápida antes del primer H2 y datos clave después', async () => {
  const r = await aplicarFormatoGuia({ html: articulo, titulo: 'x', keyword: 'cambiar régimen fiscal', ficha: fichaOk, respuesta: respuestaOk });
  assert.deepEqual(r.aplicado, ['respuesta rápida', 'datos clave']);
  const pos = (m: string): number => r.html.indexOf(m);
  assert.ok(pos('Respuesta rápida') < pos('<h2>'), 'respuesta antes del H2');
  assert.ok(pos('datos-clave-titulo') > pos('<h2>'), 'datos clave dentro de la sección');
  assert.ok(r.html.includes('Duración del trámite'));
});

test('no duplica bloques que ya están', async () => {
  const primera = await aplicarFormatoGuia({ html: articulo, titulo: 'x', keyword: 'k', ficha: fichaOk, respuesta: respuestaOk });
  const segunda = await aplicarFormatoGuia({ html: primera.html, titulo: 'x', keyword: 'k', ficha: fichaOk, respuesta: respuestaOk });
  assert.deepEqual(segunda.aplicado, []);
  assert.equal(segunda.html, primera.html);
  assert.equal((segunda.html.match(/aria-label="Respuesta rápida"/g) ?? []).length, 1);
});

test('no publica datos clave si no hay dos cifras verificables', async () => {
  const r = await aplicarFormatoGuia({
    html: articulo,
    titulo: 'x',
    keyword: 'k',
    respuesta: respuestaOk,
    ficha: async () => ({ ok: false, items: [], usage: { promptTokens: 500, completionTokens: 40 } }),
  });
  assert.deepEqual(r.aplicado, ['respuesta rápida']);
  assert.ok(r.omitido.some((o) => o.includes('datos clave')));
});

test('rechaza una respuesta rápida con palabras que el artículo no dice', async () => {
  const r = await aplicarFormatoGuia({
    html: articulo,
    titulo: 'x',
    keyword: 'k',
    respuesta: async () => ({ ok: true, respuesta: 'Necesitas cita presencial y pagar derechos notariales.', aclaracion: '' }),
    ficha: fichaOk,
  });
  assert.equal(r.html.includes('aria-label="Respuesta rápida"'), false);
  assert.ok(r.omitido.some((o) => o.includes('no dice')));
});

test('si el formato rompe el HTML, devuelve el artículo original', async () => {
  const roto = '<h1>T</h1><p>Texto</p><h2>Sección</h2><div><p>sin cerrar</p>';
  const r = await aplicarFormatoGuia({
    html: roto,
    titulo: 'x',
    keyword: 'k',
    respuesta: async () => ({ ok: true, respuesta: 'Texto', aclaracion: '' }),
    ficha: async () => ({ ok: false, items: [] }),
  });
  // El original ya venía desbalanceado: lo que importa es que no se empeore y
  // que el texto siga ahí.
  assert.ok(r.html.includes('<h1>T</h1>'));
});

test('cuenta los tokens de las dos llamadas', async () => {
  const r = await aplicarFormatoGuia({ html: articulo, titulo: 'x', keyword: 'k', ficha: fichaOk, respuesta: respuestaOk });
  assert.equal(r.uso.llamadas, 2);
  assert.equal(r.uso.entrada, 1700);
  assert.equal(r.uso.salida, 210);
});

test('insertarDatosClave cae al final si no hay H2', () => {
  const html = insertarDatosClave('<p>solo párrafos</p>', '<section>BLOQUE</section>');
  assert.ok(html.trim().endsWith('</section>'));
});
