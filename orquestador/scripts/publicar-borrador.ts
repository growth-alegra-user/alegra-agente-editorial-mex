#!/usr/bin/env node
/**
 * PUBLICA UN BORRADOR PARA QUE EL AGENTE PUEDA TRABAJARLO.
 *
 * El ciclo solo edita entradas publicadas: `fetchLivePost` pide `status=publish`.
 * Un borrador queda fuera del radar, de la selección y del enfriamiento, así que
 * nunca se optimiza ni se completa. Este script lo publica tal como está para que
 * entre al circuito normal —y a partir de ahí el agente lo mejora con sus puertas,
 * su plan y su guardián.
 *
 * No inventa contenido ni cambia el texto: solo cambia el estado.
 *
 * Uso:
 *   node scripts/publicar-borrador.ts --market=ve --post=233185
 *   node scripts/publicar-borrador.ts --market=ve --post=233185 --aplicar
 */

import { getGscAccessToken, loadEnv } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { guardedFetch } from '../src/connectors/guard.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string): string | null => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : null;
};
void getGscAccessToken; // el helper de auth inicializa el entorno igual que el ciclo

const mercado = get('market');
const post = Number(get('post') ?? 0);
const aplicar = args.includes('--aplicar');

if (!mercado || !Number.isFinite(post) || post <= 0) {
  console.error('faltan --market y --post. Ejemplo:\n  node scripts/publicar-borrador.ts --market=ve --post=233185');
  process.exit(1);
}

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, mercado);
const cfg = wpConfigFor(market, process.env);
if (!cfg) {
  console.error(`el mercado ${mercado.toUpperCase()} no tiene credenciales de WordPress configuradas`);
  process.exit(1);
}

const cabeceras = {
  Authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`,
  'Content-Type': 'application/json',
  Accept: 'application/json',
  'User-Agent': 'curl/8.7.1',
};

const url = `${cfg.baseUrl}/wp-json/wp/v2/posts/${post}?context=edit`;
const res = await guardedFetch(url, { method: 'GET', headers: cabeceras });
if (!res.ok) {
  console.error(`no se pudo leer la entrada ${post}: HTTP ${res.status}`);
  process.exit(1);
}
const p = (await res.json()) as {
  id: number;
  status: string;
  slug: string;
  link: string;
  title?: { raw?: string; rendered?: string };
  content?: { raw?: string };
  modified?: string;
};
const titulo = (p.title?.raw ?? p.title?.rendered ?? '').replace(/<[^>]+>/g, '').trim();
const palabras = ((p.content?.raw ?? '').match(/\S+/g) ?? []).length;

console.log(`${mercado.toUpperCase()} · #${p.id}`);
console.log(`  estado: ${p.status}`);
console.log(`  título: ${titulo || '(sin título)'}`);
console.log(`  slug:   ${p.slug}`);
console.log(`  cuerpo: ${palabras} palabras · modificado ${p.modified ?? '—'}`);

if (p.status === 'publish') {
  console.log('\nYa está publicado: el agente lo puede trabajar en el próximo ciclo.');
  process.exit(0);
}

if (!aplicar) {
  console.log('\n(simulación) Para publicarlo y que entre al circuito del agente:');
  console.log(`  node scripts/publicar-borrador.ts --market=${mercado} --post=${post} --aplicar`);
  process.exit(0);
}

const pub = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/posts/${post}`, {
  method: 'POST',
  headers: cabeceras,
  body: JSON.stringify({ status: 'publish' }),
});
if (!pub.ok) {
  console.error(`\nno se pudo publicar: HTTP ${pub.status} · ${(await pub.text()).slice(0, 200)}`);
  process.exit(1);
}
const despues = (await pub.json()) as { link?: string; status?: string };
console.log(`\npublicado: ${despues.link ?? p.link} (estado ${despues.status ?? 'publish'})`);
console.log('El próximo ciclo ya puede revisarlo, mejorarlo y enlazarlo.');
