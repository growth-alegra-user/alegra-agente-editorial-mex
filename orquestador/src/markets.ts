/**
 * Registro de mercados.
 *
 * Regla del proyecto: agregar un blog es agregar un archivo de configuración,
 * no recompilar lógica. Este cargador valida todo al arrancar y falla cerrado:
 * un mercado mal configurado no se ignora en silencio, se reporta.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Market } from './core/types.ts';

export type LoadResult = {
  markets: Market[];
  inactive: Market[];
  errors: Array<{ file: string; message: string }>;
};

const REQUIRED: readonly string[] = [
  'id',
  'countryCode',
  'host',
  'basePath',
  'locale',
  'languageCode',
  'currency',
  'currencySymbol',
  'timezone',
  'gscProperty',
  'tone',
  'officialSources',
  'competitors',
  'ctrBenchmarks',
  'alerts',
];

export function validateMarket(raw: unknown, file: string): { market?: Market; errors: string[] } {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null) return { errors: ['el archivo no contiene un objeto'] };
  const obj = raw as Record<string, unknown>;

  for (const key of REQUIRED) {
    if (obj[key] === undefined || obj[key] === null) errors.push(`falta el campo obligatorio "${String(key)}"`);
  }

  if (typeof obj.basePath === 'string' && !obj.basePath.startsWith('/')) {
    errors.push(`basePath debe empezar por "/" (recibido: "${obj.basePath}")`);
  }
  if (typeof obj.id === 'string' && !/^[a-z]{2}$/.test(obj.id)) {
    errors.push(`id debe ser de dos letras minúsculas (recibido: "${obj.id}")`);
  }
  const bands = obj.ctrBenchmarks;
  if (bands !== undefined && !Array.isArray(bands)) errors.push('ctrBenchmarks debe ser una lista');

  if (errors.length > 0) return { errors: errors.map((e) => `${file}: ${e}`) };
  return { market: obj as unknown as Market, errors: [] };
}

export function loadMarkets(dir: string): LoadResult {
  const files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const markets: Market[] = [];
  const inactive: Market[] = [];
  const errors: LoadResult['errors'] = [];

  for (const file of files) {
    const path = join(dir, file);
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      const { market, errors: errs } = validateMarket(raw, file);
      if (market) {
        if (market.active === false) inactive.push(market);
        else markets.push(market);
      }
      for (const e of errs) errors.push({ file, message: e });
    } catch (err) {
      errors.push({ file, message: `JSON inválido: ${(err as Error).message}` });
    }
  }

  const ids = new Set<string>();
  for (const m of [...markets, ...inactive]) {
    if (ids.has(m.id)) errors.push({ file: `${m.id}.json`, message: `id de mercado duplicado: ${m.id}` });
    ids.add(m.id);
  }

  return { markets, inactive, errors };
}

export function getMarket(markets: Market[], id: string): Market {
  const found = markets.find((m) => m.id === id);
  if (!found) {
    throw new Error(`Mercado "${id}" no configurado. Disponibles: ${markets.map((m) => m.id).join(', ')}`);
  }
  return found;
}
