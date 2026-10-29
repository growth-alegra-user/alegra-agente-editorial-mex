#!/usr/bin/env node
/**
 * Diagnóstico del gateway LiteLLM de Alegra.
 *
 * Lee `base_url` y `api_key` del bloque `provider: custom` de la configuración
 * de Hermes (no se imprimen valores), consulta /v1/models y lista los alias
 * disponibles. No gasta tokens: no envía ninguna completación.
 */

import { readFileSync } from 'node:fs';

const CONFIG = 'C:/Users/ferna/AppData/Local/hermes/config.yaml';

function readBlock(file: string): { baseUrl: string | null; apiKey: string | null } {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const start = lines.findIndex((l) => /^\s*provider:\s*["']?custom["']?\s*$/.test(l));
  if (start === -1) return { baseUrl: null, apiKey: null };

  let baseUrl: string | null = null;
  let apiKey: string | null = null;

  // Se explora el bloque del provider hasta el siguiente bloque de nivel 2.
  for (let i = start; i < Math.min(lines.length, start + 40); i += 1) {
    const line = lines[i] ?? '';
    if (i > start && /^\s{0,2}\S/.test(line) && !line.trim().startsWith('#')) break;
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;

    const b = /^base_url:\s*(.+)$/.exec(trimmed);
    if (b && !baseUrl) baseUrl = b[1]!.trim().replace(/^["']|["']$/g, '');

    const k = /^api_key:\s*(.+)$/.exec(trimmed);
    if (k && !apiKey) apiKey = k[1]!.trim().replace(/^["']|["']$/g, '');
  }
  return { baseUrl, apiKey };
}

async function main(): Promise<void> {
  const { baseUrl, apiKey } = readBlock(CONFIG);
  console.log('base_url:', baseUrl ?? 'NO ENCONTRADA');
  console.log('api_key:', apiKey ? `presente (${apiKey.length} caracteres)` : 'NO ENCONTRADA');

  if (!baseUrl) {
    console.log('\nNo se pudo leer la configuración del gateway.');
    return;
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/models`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  console.log(`\nGET ${url}`);
  const res = await fetch(url, { headers });
  const text = await res.text();
  console.log('HTTP', res.status);

  if (!res.ok) {
    console.log(text.slice(0, 400));
    return;
  }

  try {
    const json = JSON.parse(text) as { data?: Array<{ id?: string; owned_by?: string }> };
    const models = (json.data ?? []).map((m) => m.id).filter((x): x is string => typeof x === 'string');
    console.log(`alias disponibles (${models.length}):`);
    for (const m of models.sort()) console.log('  -', m);
  } catch {
    console.log('respuesta no JSON:', text.slice(0, 300));
  }
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
