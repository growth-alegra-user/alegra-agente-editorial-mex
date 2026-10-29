#!/usr/bin/env node
/**
 * Prepara el `.env` para la aprobación humana.
 *
 * - APP_SECRET: se genera aquí, 32 bytes en hexadecimal. Firma los enlaces.
 * - APPROVAL_BASE_URL: dónde vive el servicio. En local es localhost; en
 *   Coolify será el dominio público, y ESE es el que hace clicables los botones
 *   del canal.
 * - APPROVAL_PORT: puerto local del servicio.
 */

import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const ENV = '.env';
const BASE = process.env.APPROVAL_BASE_URL_ARG ?? 'http://localhost:4180';

const lines: string[] = [];
if (existsSync(ENV)) {
  for (const line of readFileSync(ENV, 'utf8').split(/\r?\n/)) {
    if (/^(APP_SECRET|APPROVAL_BASE_URL|APPROVAL_PORT|APPROVAL_ACTOR)=/.test(line)) continue;
    lines.push(line);
  }
}
while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') lines.pop();

const secret = randomBytes(32).toString('hex');
lines.push(`APP_SECRET="${secret}"`);
lines.push(`APPROVAL_BASE_URL="${BASE}"`);
lines.push('APPROVAL_PORT="4180"');
lines.push('APPROVAL_ACTOR="fernanda"');

writeFileSync(ENV, `${lines.join('\n')}\n`, 'utf8');
console.log(`APP_SECRET generado (${secret.length} caracteres hex)`);
console.log(`APPROVAL_BASE_URL=${BASE}`);
