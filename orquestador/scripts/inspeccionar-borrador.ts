/** Inspección de una entrada real en WordPress: qué quedó guardado. Uso: node scripts/inspeccionar-borrador.ts --market=pa --slug=cufe */
import { loadEnv } from '../src/auth.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { loadMarkets, getMarket } from '../src/markets.ts';
import { guardedFetch } from '../src/connectors/guard.ts';

loadEnv();

const arg = (k: string, d: string) => {
  const hit = process.argv.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};

const { markets } = loadMarkets('config/markets');
const cfg = wpConfigFor(getMarket(markets, arg('market', 'pa')))!;
const h = { Authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}` };

const r = await guardedFetch(
  `${cfg.baseUrl}/wp-json/wp/v2/posts?slug=${arg('slug', 'cufe')}&status=any&context=edit`,
  { method: 'GET', headers: h },
);
const arr = JSON.parse(await r.text()) as Array<Record<string, unknown>>;
const p = arr[0] ?? {};
const contenido = String((p.content as { raw?: string })?.raw ?? '');

console.log('titulo:', (p.title as { raw?: string })?.raw ?? '');
console.log('slug:', p.slug, '| categorias:', JSON.stringify(p.categories), '| etiquetas:', JSON.stringify(p.tags));
console.log('meta SEO:', Object.keys((p.meta as object) ?? {}).filter((k) => /rank|seo|yoast/i.test(k)).join(',') || '(ninguna)');
console.log('H1:', (contenido.match(/<h1/g) ?? []).length, '| H2:', (contenido.match(/<h2/g) ?? []).length);
console.log('tarjetas ie-num:', (contenido.match(/ie-num/g) ?? []).length);
console.log('palabras:', contenido.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length);
console.log('primeros 240 caracteres:', contenido.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240));
