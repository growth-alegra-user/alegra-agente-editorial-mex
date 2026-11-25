#!/usr/bin/env node
/**
 * Valida las prioridades editoriales de un mercado antes de que las use el ciclo.
 *
 * Es la aduana del radar: Codex (o cualquiera) puede escribir
 * `config/editorial/prioridades/<mercado>.radar.json`, pero no puede colar un
 * titular como si fuera una norma leída. Aquí se rechaza:
 *   - un `estado: "validada"` sin hechos con artículo;
 *   - una URL que no pertenece al mercado;
 *   - un tema sin consultas o con una sola palabra suelta.
 *
 * Uso:  node scripts/validar-prioridades.ts --market=ve
 *       node scripts/validar-prioridades.ts --market=ve --json
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { validarPrioridades, type ProblemaPrioridad } from '../src/editorial/validar-prioridades.ts';

const arg = (n: string): string | null => {
  const p = process.argv.find((a) => a.startsWith(`--${n}=`));
  return p ? p.slice(n.length + 3) : null;
};
const marketId = arg('market') ?? 've';
const comoJson = process.argv.includes('--json');

const { markets } = loadMarkets(join(ROOT, 'config', 'markets'));
const market = getMarket(markets, marketId);
const prefijo = `https://${market.host}${market.basePath || ''}/`;

const archivos = [`${marketId}.json`, `${marketId}.radar.json`].map((n) => join(ROOT, 'config', 'editorial', 'prioridades', n));
const problemas: ProblemaPrioridad[] = [];
let total = 0;

for (const archivo of archivos) {
  // Un mercado sin prioridades es válido: el ciclo corre igual, sin ellas.
  if (!existsSync(archivo)) continue;
  let items: unknown[] = [];
  try {
    items = (JSON.parse(readFileSync(archivo, 'utf8')) as { items?: unknown[] }).items ?? [];
  } catch (e) {
    problemas.push({ indice: 0, id: '(archivo)', error: `JSON inválido: ${(e as Error).message}` });
    continue;
  }
  total += items.length;
  const nombre = archivo.slice(archivo.lastIndexOf('prioridades') + 11);
  for (const pr of validarPrioridades(items, prefijo)) problemas.push({ ...pr, id: `${nombre} · ${pr.id}` });
}

if (comoJson) {
  console.log(JSON.stringify({ market: marketId, items: total, problemas }, null, 2));
} else {
  console.log(
    total === 0
      ? `${marketId.toUpperCase()} · sin prioridades editoriales (0 items): el ciclo corre igual`
      : `${marketId.toUpperCase()} · ${total} prioridad(es) revisadas`,
  );
  if (problemas.length === 0) {
    console.log('sin problemas: el ciclo puede usarlas');
  } else {
    console.log(`\n${problemas.length} problema(s):`);
    for (const p of problemas) console.log(`  · [${p.indice + 1}] ${p.id}: ${p.error}`);
  }
}
process.exit(problemas.length === 0 ? 0 : 1);
