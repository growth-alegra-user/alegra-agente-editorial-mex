#!/usr/bin/env node
/**
 * Prueba el gateway LiteLLM con la clave que esté disponible en el entorno.
 * Nunca imprime la clave; solo el resultado de /v1/models.
 */

import { readFileSync } from 'node:fs';

const CONFIG = 'C:/Users/ferna/AppData/Local/hermes/config.yaml';
const BASE = 'https://alegra-litellm.alegra.com/v1';

function findAnyApiKey(): string | null {
  const lines = readFileSync(CONFIG, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;
    const m = /^api_key:\s*(\S+)$/.exec(trimmed);
    if (m && m[1] && m[1].startsWith('sk-')) return m[1];
  }
  return process.env.LITELLM_API_KEY ?? null;
}

async function main(): Promise<void> {
  const key = findAnyApiKey();
  if (!key) {
    console.log('No hay ninguna clave sk- en la configuración ni en LITELLM_API_KEY.');
    return;
  }
  console.log(`Probando /v1/models con la clave encontrada (${key.slice(0, 5)}…, ${key.length} caracteres)`);

  const res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
  const text = await res.text();
  console.log('HTTP', res.status);

  if (!res.ok) {
    console.log(text.slice(0, 300));
    return;
  }

  const json = JSON.parse(text) as { data?: Array<{ id?: string }> };
  const ids = (json.data ?? []).map((m) => m.id).filter((x): x is string => typeof x === 'string');
  console.log(`alias disponibles (${ids.length}):`);
  for (const id of ids.sort()) console.log('  -', id);
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
