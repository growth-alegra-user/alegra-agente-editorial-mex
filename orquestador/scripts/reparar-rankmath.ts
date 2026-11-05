/**
 * Repara los campos de Rank Math de una entrada ya publicada.
 *
 * Las entradas creadas antes del arreglo del id se publicaron sin escribir Rank
 * Math (el bloque que lo hace exige `postId` y llegaba vacío). El artículo se ve
 * bien en la web porque el `<meta name="description">` sale del extracto, pero en
 * el editor los campos están en blanco y no hay keyword foco.
 *
 *   node scripts/reparar-rankmath.ts --market=pa --slug=que-es-cufe [--keyword="cufe"]
 *
 * Solo escribe metadatos de Rank Math. No toca el contenido, el título ni el slug.
 */

import { loadEnv } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { fetchLivePost } from '../src/drafts/intervene.ts';
import { guardarMetaSeo } from '../src/drafts/publicar.ts';

const arg = (nombre: string, porDefecto?: string): string | undefined => {
  const p = process.argv.find((a) => a.startsWith(`--${nombre}=`));
  return p ? p.slice(nombre.length + 3) : porDefecto;
};

const marketId = arg('market', 'mx')!;
const slug = arg('slug');
if (!slug) {
  console.error('falta --slug (el slug de la entrada publicada)');
  process.exit(1);
}

loadEnv();
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const wpCfg = wpConfigFor(market);
if (!wpCfg) {
  console.error(`sin credenciales de WordPress para ${marketId}`);
  process.exit(1);
}

const post = await fetchLivePost(wpCfg, slug, market.wpPostTypes ?? ['posts']);
if (!post) {
  console.error(`no existe una entrada publicada con el slug «${slug}» en ${marketId}`);
  process.exit(1);
}

const sinStopwords = slug
  .split('-')
  .filter((w) => !['que', 'es', 'el', 'la', 'los', 'las', 'de', 'del', 'en', 'un', 'una', 'y', 'o', 'para', 'por', 'con', 'como'].includes(w))
  .join(' ');
const keyword = arg('keyword') ?? sinStopwords;
const titulo = post.title.replace(/<[^>]+>/g, '').trim();
const descripcion = post.excerpt.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

console.log(`entrada: ${post.id} · ${titulo}`);
console.log(`keyword: «${keyword}» · descripción: ${descripcion.length} caracteres`);

const r = await guardarMetaSeo(wpCfg, post.id, { titulo, descripcion, keyword });
if (!r.ok) {
  console.error(`✖ Rank Math: ${r.error}`);
  process.exit(1);
}
console.log('✅ Rank Math: meta título, meta descripción y keyword foco guardados');
console.log(`   revisiona en: ${post.link}/?v=${Date.now()}`);
