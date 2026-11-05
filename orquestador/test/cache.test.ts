/**
 * Caché de la investigación que se paga: brief y volumen de Ahrefs.
 *
 * Lo que se prueba es lo que evita pagar dos veces: que el dato se guarde, que
 * caduque, y —lo más importante— que un brief de otra consulta u otra URL NO se
 * reutilice. Reutilizarlo mezcla dos trabajos y produce el artículo equivocado.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  TTL_DIA_MS,
  guardarBrief,
  guardarCache,
  leerBriefReutilizable,
  leerCacheFresca,
  rutaBriefCache,
} from '../src/jobs/cache.ts';

const dir = (): string => mkdtempSync(join(tmpdir(), 'cache-editorial-'));
const sinAcentos = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

test('lo guardado se lee mientras no caduque y desaparece al día siguiente', () => {
  const archivo = join(dir(), 'sub', 'volumen.json');
  guardarCache(archivo, { rows: [{ keyword: 'diot', volume: 100 }] });

  const fresco = leerCacheFresca<{ at: number; rows: Array<{ keyword: string; volume: number }> }>(archivo);
  assert.equal(fresco?.rows[0]?.volume, 100);

  const manana = Date.now() + TTL_DIA_MS + 1000;
  assert.equal(leerCacheFresca(archivo, TTL_DIA_MS, manana), null);
});

test('un archivo corrupto se trata como «no hay caché», no revienta', () => {
  const archivo = join(dir(), 'roto.json');
  writeFileSync(archivo, '{ esto no es json', 'utf8');
  assert.equal(leerCacheFresca(archivo), null);
});

test('el brief se reutiliza solo para la misma consulta y la misma URL', () => {
  const archivo = rutaBriefCache(dir(), 'mx::intervencion::contalink');
  guardarBrief(archivo, {
    query: 'contalink',
    url: 'https://blog.alegra.com/mexico/alegra-vs-contalink/',
    briefMd: '# Brief — contalink',
    confianza: 0.8,
  });

  const igual = leerBriefReutilizable(archivo, {
    query: 'contalink',
    url: 'https://blog.alegra.com/mexico/alegra-vs-contalink/',
  });
  assert.equal(igual?.confianza, 0.8);
  assert.match(igual?.briefMd ?? '', /Brief — contalink/);

  // Otra consulta: el brief no sirve.
  assert.equal(leerBriefReutilizable(archivo, { query: 'constancia fiscal', url: 'https://blog.alegra.com/mexico/alegra-vs-contalink/' }), null);
  // Misma consulta, otra URL (la corrida descendió): tampoco.
  assert.equal(leerBriefReutilizable(archivo, { query: 'contalink', url: 'https://blog.alegra.com/mexico/otra/' }), null);
});

test('un brief caducado no se reutiliza aunque coincida todo', () => {
  const archivo = rutaBriefCache(dir(), 'mx::intervencion::contalink');
  guardarBrief(archivo, { query: 'q', url: 'u', briefMd: '# Brief', confianza: 0.5 });
  assert.equal(leerBriefReutilizable(archivo, { query: 'q', url: 'u' }, TTL_DIA_MS, Date.now() + TTL_DIA_MS + 1), null);
});

test('el id del trabajo con «::» se convierte en un nombre de archivo válido', () => {
  const ruta = rutaBriefCache(join('data', 'estado', 'briefs'), 'mx::intervencion::constancia de situación fiscal');
  assert.ok(!ruta.includes('::'), ruta);
  assert.ok(sinAcentos(ruta).endsWith('.json'), ruta);
  assert.match(ruta, /^data[\\/]estado[\\/]briefs[\\/]/);
});
