#!/usr/bin/env node
/**
 * Vuelca al `.env` del proyecto la configuración del gateway LiteLLM.
 *
 * - La clave se copia desde la configuración de Hermes. NUNCA se imprime.
 * - El alias se fija a `alegra-balanced`, que sí existe en el gateway.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const CONFIG = 'C:/Users/ferna/AppData/Local/hermes/config.yaml';
const ENV = '.env';
const BASE = 'https://alegra-litellm.alegra.com/v1';
const ALIAS = 'alegra-balanced';

function findKey(): string | null {
  for (const line of readFileSync(CONFIG, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith('#')) continue;
    const m = /^api_key:\s*(\S+)$/.exec(t);
    if (m && m[1] && m[1].startsWith('sk-')) return m[1];
  }
  return null;
}

const key = findKey();
if (!key) {
  console.error('No se encontró ninguna clave sk- en la configuración.');
  process.exit(1);
}

const lines: string[] = [];
if (existsSync(ENV)) {
  for (const line of readFileSync(ENV, 'utf8').split(/\r?\n/)) {
    if (/^(LITELLM_API_KEY|LITELLM_BASE_URL|EDITORIAL_MODEL_ALIAS)=/.test(line)) continue;
    lines.push(line);
  }
}
while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();

lines.push(`LITELLM_API_KEY="${key}"`);
lines.push(`LITELLM_BASE_URL="${BASE}"`);
lines.push(`EDITORIAL_MODEL_ALIAS="${ALIAS}"`);

writeFileSync(ENV, `${lines.join('\n')}\n`, 'utf8');
console.log(`escrito .env → alias=${ALIAS} · base=${BASE} · clave presente (${key.length} caracteres)`);
