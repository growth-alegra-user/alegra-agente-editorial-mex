import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complete } from '../src/llm/client.ts';

const CFG = { baseUrl: 'https://alegra-litellm.alegra.com/v1', apiKey: 'clave-de-prueba', alias: 'alegra-balanced' };

/** Respuesta del gateway con el texto que provocaba el falso positivo. */
function respuestaConTexto(texto: string, status: number): void {
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        id: 'x',
        object: 'chat.completion',
        model: 'alegra-balanced',
        choices: [{ message: { role: 'assistant', content: texto }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 20 },
      }),
      { status, headers: { 'Content-Type': 'application/json' } },
    )) as unknown as typeof fetch;
}

test('una respuesta 200 que menciona «model not found» en el contenido NO es un alias ausente', async () => {
  const original = globalThis.fetch;
  try {
    respuestaConTexto('{"titulo":"x"} // el artículo habla de un model not found en la API', 200);
    const res = await complete(CFG, { system: 's', user: 'u', level: 'low' });
    assert.equal(res.ok, true, `debía aceptar la respuesta: ${res.error ?? ''}`);
    assert.match(res.text, /model not found/);
  } finally {
    globalThis.fetch = original;
  }
});

test('un 404 real sí se reporta como alias inexistente', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'model not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;
    await assert.rejects(
      () => complete(CFG, { system: 's', user: 'u', level: 'low' }),
      /no está disponible en el gateway/,
    );
  } finally {
    globalThis.fetch = original;
  }
});
