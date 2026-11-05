/**
 * El latido de la corrida es la única prueba de que el cron corre.
 * Coolify no avisa cuando una Scheduled Task falla: sin esto, un mes en silencio
 * se lee igual que «no había nada que hacer».
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { disparadorDe, horasSinLatido, leerLatido, registrarFin, registrarInicio } from '../src/jobs/latido.ts';

const tmp = (): { latido: string; historial: string } => {
  const d = mkdtempSync(join(tmpdir(), 'latido-'));
  return { latido: join(d, 'corridas', 'mx.json'), historial: join(d, 'corridas.log') };
};

test('sin terminal interactiva la corrida es del cron', () => {
  assert.equal(disparadorDe(false), 'cron');
  assert.equal(disparadorDe(true), 'manual');
});

test('el arranque deja constancia de mercado, hora y disparador', () => {
  const { latido } = tmp();
  const ahora = new Date('2026-11-06T06:15:00Z');
  registrarInicio(latido, { market: 'mx', disparador: 'cron', ahora });
  const leido = leerLatido(latido);
  assert.equal(leido?.market, 'mx');
  assert.equal(leido?.disparador, 'cron');
  assert.equal(leido?.inicio, ahora.toISOString());
  assert.equal(leido?.fin, undefined, 'una corrida en curso no tiene fin');
});

test('el cierre guarda el resultado y deja una línea en el historial', () => {
  const { latido, historial } = tmp();
  registrarInicio(latido, { market: 'mx', disparador: 'cron', ahora: new Date('2026-11-06T06:15:00Z') });
  registrarFin(latido, historial, 'ok', 'publicado (título y meta)', new Date('2026-11-06T06:19:00Z'));

  const cerrado = leerLatido(latido);
  assert.equal(cerrado?.resultado, 'ok');
  assert.equal(cerrado?.detalle, 'publicado (título y meta)');
  assert.ok(cerrado?.fin);

  const linea = readFileSync(historial, 'utf8').trim();
  assert.match(linea, /2026-11-06T06:15:00\.000Z · mx · cron · ok · publicado/);
});

test('un fallo también queda escrito: es el caso que nadie ve', () => {
  const { latido, historial } = tmp();
  registrarInicio(latido, { market: 'pa', disparador: 'cron' });
  registrarFin(latido, historial, 'fallido', 'falló en publicación: integridad HTML');
  assert.match(readFileSync(historial, 'utf8'), /pa · cron · fallido · falló en publicación/);
});

test('las horas sin latido dicen si el cron lleva tiempo mudo', () => {
  const { latido } = tmp();
  const inicio = new Date('2026-11-01T06:15:00Z');
  registrarInicio(latido, { market: 'mx', disparador: 'cron', ahora: inicio });
  const horas = horasSinLatido(leerLatido(latido), new Date('2026-11-03T06:15:00Z'));
  assert.equal(horas, 48);
  assert.equal(horasSinLatido(null), null);
});
