/**
 * Comprueba de punta a punta si Rank Math acepta meta por su ruta REST:
 * lee el <title> público, escribe un meta título, vuelve a leerlo y restaura.
 * Uso: node scripts/rankmath-verificar.ts --market=ve --slug=nota-de-entrega
 */
import { loadEnv } from '../src/auth.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { loadMarkets, getMarket } from '../src/markets.ts';
import { guardedFetch } from '../src/connectors/guard.ts';

loadEnv();

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d;

const { markets } = loadMarkets('config/markets');
const cfg = wpConfigFor(getMarket(markets, arg('market', 've')))!;
const auth = `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`;
const slug = arg('slug', 'nota-de-entrega');

const lista = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/posts?slug=${slug}&status=publish&per_page=1`, {
  method: 'GET',
  headers: { Authorization: auth },
});
const posts = JSON.parse(await lista.text()) as Array<{ id: number; link: string }>;
if (!posts[0]) {
  console.log('no se encontró una entrada publicada con slug', slug);
  process.exit(1);
}
const { id, link } = posts[0];

const leerTitulo = async (): Promise<string> => {
  // Cache-buster: la página puede venir de caché y mostrar el título anterior.
  const r = await fetch(`${link}?v=${Date.now()}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AlegraIE/1.0)', 'Cache-Control': 'no-cache' },
  });
  const html = await r.text();
  const title = (/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '(sin título)').trim();
  const desc = (/<meta name="description" content="([^"]*)"/i.exec(html)?.[1] ?? '(sin description)').slice(0, 120);
  return `title: ${title}\n   description: ${desc}`;
};

const escribirMeta = async (titulo: string, descripcion: string): Promise<void> => {
  const r = await fetch(`${cfg.baseUrl}/wp-json/rankmath/v1/updateMeta`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ objectID: id, objectType: 'post', meta: { rank_math_title: titulo, rank_math_description: descripcion } }),
  });
  console.log('updateMeta →', r.status, (await r.text()).slice(0, 120));
};

console.log('entrada:', id, link);
const antes = await leerTitulo();
console.log('title actual:', antes);

await escribirMeta('PRUEBA AGENTE — meta título', 'PRUEBA AGENTE — meta descripción de prueba temporal.');
await new Promise((r) => setTimeout(r, 1500));
const despues = await leerTitulo();
console.log('title tras escribir:', despues);
console.log(despues.includes('PRUEBA AGENTE') ? '✅ Rank Math acepta el cambio' : '❌ Rank Math NO aplicó el cambio');

await escribirMeta('', '');
await new Promise((r) => setTimeout(r, 1500));
console.log('title restaurado:', await leerTitulo());
