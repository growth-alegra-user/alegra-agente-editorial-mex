#!/usr/bin/env node
/**
 * Verifica el webhook de Google Chat con un mensaje de prueba y confirma en qué
 * espacio quedó publicado.
 */

import { readFileSync } from 'node:fs';
import { postText } from '../src/connectors/gchat.ts';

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
  const url = process.env.GCHAT_WEBHOOK_URL;
  if (!url) {
    console.error('Falta GCHAT_WEBHOOK_URL en .env');
    process.exit(1);
  }

  const results = await postText(
    url,
    'Prueba de conexión del Agente Editorial IE.\n\nSi lees esto, el agente ya puede publicar alertas y briefs aquí.',
  );

  for (const r of results) {
    if (r.ok) {
      console.log(`✔ publicado · espacio: ${r.spaceDisplayName ?? r.spaceName ?? '—'}`);
    } else {
      console.log(`✖ fallo HTTP ${r.httpStatus}: ${r.error}`);
    }
  }
}

main().catch((err) => {
  console.error(`✖ ${(err as Error).message}`);
  process.exit(1);
});
