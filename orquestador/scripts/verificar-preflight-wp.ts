#!/usr/bin/env node
/**
 * Preflight de solo lectura: ¿existe ya este slug en el subsitio?
 *
 * Sirve para comprobar la regla «nada de borradores de artículos publicados»
 * sin crear nada en WordPress.
 */

import { readFileSync } from 'node:fs';
import { loadEnv } from '../src/auth.ts';
import { loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { slugExists } from '../src/drafts/wp-draft.ts';
import { getMarket } from '../src/markets.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, def?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};

const marketId = get('market', 'mx')!;
const slugs = args.filter((a) => a.startsWith('--slug=')).map((a) => a.split('=')[1]!);

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);
if (!cfg) {
  console.error('Sin credenciales de WordPress para ese mercado.');
  process.exit(1);
}

console.log(`mercado : ${marketId} (${cfg.baseUrl})`);
console.log(`tipos   : ${(market.wpPostTypes ?? ['posts']).join(', ')}`);
console.log('');

for (const slug of slugs) {
  const found = await slugExists(cfg, slug, market.wpPostTypes);
  if (found) {
    console.log(`BLOQUEADO  ${slug}\n           ya existe en ${found}`);
  } else {
    console.log(`LIBRE      ${slug}\n           no existe: se puede crear borrador`);
  }
}
