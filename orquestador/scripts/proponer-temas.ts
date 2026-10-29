#!/usr/bin/env node
/**
 * Propone temas para artículo NUEVO: comprueba demanda (DataForSEO) y si el
 * slug ya existe en WordPress.
 *
 * Solo lectura: no crea nada.
 *
 * Uso:
 *   node scripts/proponer-temas.ts --market=mx --tema="calculadora de prestaciones" --tema="tabla de isr"
 */

import { loadEnv } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { slugExists } from '../src/drafts/wp-draft.ts';
import { readCredentials, searchVolume } from '../src/connectors/dataforseo.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, def?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};

const marketId = get('market', 'mx')!;
const temas = args.filter((a) => a.startsWith('--tema=')).map((a) => a.split('=').slice(1).join('='));

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);

if (temas.length === 0) {
  console.error('Falta al menos un --tema="…"');
  process.exit(1);
}

const creds = readCredentials();
const res = await searchVolume(temas, {
  locationName: market.dfsLocation,
  languageCode: market.languageCode,
  creds,
});
const volumenes = res.rows;

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

console.log(`mercado: ${marketId} · ubicación: ${market.dfsLocation}\n`);

for (const tema of temas) {
  const slug = slugify(tema);
  const vol = volumenes.find((v) => v.keyword.toLowerCase() === tema.toLowerCase());
  const volumen = vol?.searchVolume ?? null;
  const existe = cfg ? await slugExists(cfg, slug, market.wpPostTypes) : 'sin credenciales';

  const estado = existe === null ? 'LIBRE' : 'YA EXISTE';
  console.log(`${String(volumen ?? '—').padStart(9)} vol/mes · ${estado.padEnd(10)} · ${slug}`);
  if (existe && existe !== 'sin credenciales') console.log(`                       ↳ ${existe}`);
}
