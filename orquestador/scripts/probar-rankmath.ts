/** Prueba si Rank Math acepta escribir meta por su propia ruta REST. */
import { loadEnv } from '../src/auth.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { loadMarkets, getMarket } from '../src/markets.ts';

loadEnv();

const { markets } = loadMarkets('config/markets');
const cfg = wpConfigFor(getMarket(markets, 'pa'))!;
const auth = `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`;
const postId = Number(process.argv.find((a) => a.startsWith('--id='))?.split('=')[1] ?? 229169);

const cuerpos: Array<Record<string, unknown>> = [
  { objectID: postId, objectType: 'post', meta: { rank_math_title: 'PRUEBA A', rank_math_description: 'DESC A' } },
  { objectID: postId, objectType: 'post', objectIDType: 'post', meta: { rank_math_title: 'PRUEBA B', rank_math_description: 'DESC B' } },
  { post_id: postId, meta: { rank_math_title: 'PRUEBA C', rank_math_description: 'DESC C' } },
];

for (const [i, body] of cuerpos.entries()) {
  const r = await fetch(`${cfg.baseUrl}/wp-json/rankmath/v1/updateMeta`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const t = await r.text();
  console.log(`intento ${i + 1}: HTTP ${r.status} · ${t.slice(0, 220)}`);
  if (r.ok) break;
}
