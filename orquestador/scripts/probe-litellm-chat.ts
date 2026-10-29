#!/usr/bin/env node
/**
 * Llama al alias configurado con un prompt mínimo e imprime la ESTRUCTURA de la
 * respuesta (claves, finish_reason, uso), no el contenido completo.
 * Sirve para saber por qué el contenido llega vacío.
 */

import { readFileSync } from 'node:fs';

function loadEnv(): void {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m || !m[1]) continue;
    let v = m[2] ?? '';
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}

async function main(): Promise<void> {
  loadEnv();
  const base = (process.env.LITELLM_BASE_URL ?? '').replace(/\/+$/, '');
  const key = process.env.LITELLM_API_KEY ?? '';
  const alias = process.env.EDITORIAL_MODEL_ALIAS ?? 'alegra-balanced';
  console.log(`alias=${alias} base=${base} key=${key ? 'presente' : 'FALTA'}`);

  const body = {
    model: alias,
    messages: [
      { role: 'system', content: 'Responde solo con JSON válido, sin texto adicional.' },
      { role: 'user', content: 'Devuelve {"ok": true, "pais": "Panamá"} y nada más.' },
    ],
    temperature: 0,
    max_tokens: 200,
    response_format: { type: 'json_object' },
  };

  const t0 = Date.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  console.log('HTTP', res.status, `· ${Date.now() - t0} ms`);

  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text) as Record<string, unknown>;
  } catch {
    console.log('no JSON:', text.slice(0, 300));
    return;
  }

  console.log('claves de nivel superior:', Object.keys(j).join(', '));
  console.log('model:', j.model, '| finish_reason:', (j.choices as Array<Record<string, unknown>> | undefined)?.[0]?.finish_reason);
  console.log('usage:', JSON.stringify(j.usage));

  const choice = (j.choices as Array<Record<string, unknown>> | undefined)?.[0];
  const message = choice?.message as Record<string, unknown> | undefined;
  if (message) {
    console.log('claves del mensaje:', Object.keys(message).join(', '));
    const content = message.content;
    console.log('content tipo:', typeof content, '| longitud:', typeof content === 'string' ? content.length : 'n/a');
    if (typeof content === 'string' && content.length > 0) console.log('content (200):', content.slice(0, 200));
    if (message.reasoning_content) console.log('reasoning_content (200):', String(message.reasoning_content).slice(0, 200));
  } else {
    console.log('sin message. Respuesta cruda (400):', text.slice(0, 400));
  }
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
