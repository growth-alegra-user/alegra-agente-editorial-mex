#!/usr/bin/env node
/**
 * Copia el webhook de Google Chat al `.env` del proyecto.
 * El valor nunca se imprime.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const HERMES_ENV = 'C:/Users/ferna/AppData/Local/hermes/.env';
const ENV = '.env';

function readValue(file: string, key: string): string | null {
  if (!existsSync(file)) return null;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m || m[1] !== key) continue;
    let v = m[2] ?? '';
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    return v;
  }
  return null;
}

const url = readValue(HERMES_ENV, 'GCHAT_WEBHOOK_URL');
if (!url) {
  console.error('No hay GCHAT_WEBHOOK_URL en el .env de Hermes.');
  process.exit(1);
}

const host = new URL(url).host;
console.log(`webhook encontrado · host=${host} · largo=${url.length}`);

const lines: string[] = [];
if (existsSync(ENV)) {
  for (const line of readFileSync(ENV, 'utf8').split(/\r?\n/)) {
    if (/^GCHAT_WEBHOOK_URL=/.test(line)) continue;
    lines.push(line);
  }
}
while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();
lines.push(`GCHAT_WEBHOOK_URL="${url}"`);
writeFileSync(ENV, `${lines.join('\n')}\n`, 'utf8');
console.log('escrito en .env del proyecto');
