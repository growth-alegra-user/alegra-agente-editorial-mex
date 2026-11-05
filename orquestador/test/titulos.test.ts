/**
 * Alcance de la intervención y título/meta para una hipótesis de CTR.
 *
 * Lo que se prueba: que una hipótesis de CTR no se convierta en una reescritura
 * del artículo (fue el bloqueo real del 5-nov) y que lo que se publique pase las
 * mismas medidas que exige el validador del artículo.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { alcanceDeIntervencion } from '../src/drafts/alcance.ts';
import { generateTitleMeta, validarTitulos } from '../src/llm/titulos.ts';

const KW = 'alegra vs contalink';

const TITULO_OK = 'Alegra vs Contalink 2026: cuál conviene a tu empresa';
const META_OK =
  'Alegra vs Contalink: compara precio, facturación electrónica, inventario y soporte, y elige el software que conviene a tu empresa en 2026.';

test('«title y meta» es una edición mínima; un activo la vuelve estructural', () => {
  assert.equal(alcanceDeIntervencion('title y meta descripción de esta URL'), 'MINIMAL');
  assert.equal(alcanceDeIntervencion('cambiar título, meta y snippet'), 'MINIMAL');
  assert.equal(alcanceDeIntervencion('añadir una sección sobre precios'), 'SECTION');
  assert.equal(alcanceDeIntervencion('añadir tabla comparativa de planes'), 'STRUCTURAL');
  assert.equal(alcanceDeIntervencion('reescribir el artículo'), 'STRUCTURAL');
  // Sin declaración no se toca el cuerpo por sorpresa.
  assert.equal(alcanceDeIntervencion(''), 'SECTION');
});

test('el título y la meta se miden igual que en el validador', () => {
  const ok = validarTitulos({ title: TITULO_OK, metaDescription: META_OK }, KW);
  assert.equal(ok.ok, true, ok.errores.join(' | '));

  const corto = validarTitulos({ title: 'Alegra vs Contalink', metaDescription: META_OK }, KW);
  assert.equal(corto.ok, false);
  assert.match(corto.errores.join(' '), /título debe tener entre/);

  const sinKeyword = validarTitulos({ title: 'Cuál software elegir en 2026 para tu empresa', metaDescription: META_OK }, KW);
  assert.equal(sinKeyword.ok, false);
  assert.match(sinKeyword.errores.join(' '), /no contiene/);

  const metaLarga = validarTitulos({ title: TITULO_OK, metaDescription: `${META_OK} Y además muchas palabras extra que sobran del todo.` }, KW);
  assert.equal(metaLarga.ok, false);
  assert.match(metaLarga.errores.join(' '), /meta debe tener entre/);
});

test('una propuesta válida se acepta a la primera y se devuelve recortada', async () => {
  let llamadas = 0;
  const r = await generateTitleMeta({ baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' }, { consulta: KW, tituloActual: 'Viejo título' }, async () => {
    llamadas += 1;
    return { ok: true, text: JSON.stringify({ title: `  ${TITULO_OK}  `, metaDescription: META_OK }), latencyMs: 1 };
  });
  assert.equal(r.ok, true, r.error);
  assert.equal(llamadas, 1);
  assert.equal(r.title, TITULO_OK);
});

test('si la primera propuesta no cabe, se corrige una vez', async () => {
  let llamadas = 0;
  const r = await generateTitleMeta({ baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' }, { consulta: KW, tituloActual: 'Viejo título' }, async () => {
    llamadas += 1;
    const title = llamadas === 1 ? 'Alegra vs Contalink' : TITULO_OK;
    return { ok: true, text: JSON.stringify({ title, metaDescription: META_OK }), latencyMs: 1 };
  });
  assert.equal(r.ok, true, r.error);
  assert.equal(llamadas, 2);
});

test('el título y la meta piden techo suficiente para razonar y escribir', async () => {
  let pedido: number | undefined;
  const r = await generateTitleMeta({ baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' }, { consulta: KW, tituloActual: 'Viejo' }, async (_cfg, req) => {
    pedido = req.maxTokens;
    return { ok: true, text: JSON.stringify({ title: TITULO_OK, metaDescription: META_OK }), latencyMs: 1 };
  });
  assert.equal(r.ok, true);
  // Con 1.500 el razonamiento se comió el techo y la respuesta llegó vacía.
  assert.ok((pedido ?? 0) >= 4000, `maxTokens pedido: ${pedido}`);
});

test('si sigue sin cumplir las medidas, no devuelve nada publicable', async () => {
  let llamadas = 0;
  const r = await generateTitleMeta({ baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' }, { consulta: KW, tituloActual: 'Viejo título' }, async () => {
    llamadas += 1;
    return { ok: true, text: JSON.stringify({ title: 'Corto', metaDescription: 'Corta' }), latencyMs: 1 };
  });
  assert.equal(r.ok, false);
  assert.equal(llamadas, 2);
  assert.match(r.error ?? '', /título debe tener entre/);
});
