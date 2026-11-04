/**
 * Compara activos entre dos versiones de una entrada (sin modelo).
 *   node scripts/comparar-versiones.ts <postId> <revIdVieja> [mercado]
 */
import { loadEnv } from '../src/auth.ts';
loadEnv();

const [, , postId, revId, mk = 'panama'] = process.argv;
const U = process.env.WP_USER ?? '';
const P = process.env.WP_APP_PASSWORD ?? '';
const auth = { Authorization: `Basic ${Buffer.from(`${U}:${P}`).toString('base64')}` };

const base = `https://blog.alegra.com/${mk}/wp-json/wp/v2/posts`;

const traer = async (url: string): Promise<string> => {
  const r = await fetch(url, { headers: auth });
  const j = (await r.json()) as { content?: { rendered?: string } };
  return j.content?.rendered ?? '';
};

const activos = (html: string) => ({
  caracteres: html.length,
  h2: (html.match(/<h2/gi) ?? []).length,
  h3: (html.match(/<h3/gi) ?? []).length,
  tablas: (html.match(/<table/gi) ?? []).length,
  filas: (html.match(/<tr/gi) ?? []).length,
  listas: (html.match(/<(ul|ol)/gi) ?? []).length,
  iframes: (html.match(/<iframe/gi) ?? []).length,
  shortcodes: (html.match(/\[[a-z_]+[^\]]*\]/gi) ?? []).length,
  enlacesDgi: (html.match(/href="[^"]*dgi[^"]*"/gi) ?? []).length,
  enlacesOficiales: (html.match(/href="[^"]*(gob\.pa|mef\.gob\.pa|gacetaoficial)[^"]*"/gi) ?? []).length,
  enlacesInternos: (html.match(/href="https:\/\/blog\.alegra\.com/gi) ?? []).length,
  imagenes: (html.match(/<img/gi) ?? []).length,
  mencionesCufe: (html.toLowerCase().match(/cufe/g) ?? []).length,
  mencionesCafe: (html.toLowerCase().match(/cafe/g) ?? []).length,
  mencionesPrevalidador: (html.toLowerCase().match(/prevalidador/g) ?? []).length,
  faq: (html.toLowerCase().match(/preguntas frecuentes/gi) ?? []).length,
});

const [vieja, nueva] = await Promise.all([traer(`${base}/${postId}/revisions/${revId}?context=edit`), traer(`${base}/${postId}?context=edit`)]);

const a = activos(vieja);
const b = activos(nueva);
const claves = Object.keys(a) as Array<keyof typeof a>;

console.log('activo                antes   después   cambio');
console.log('─'.repeat(52));
for (const k of claves) {
  const d = b[k] - a[k];
  const flecha = d === 0 ? '=' : d > 0 ? `+${d}` : `${d}`;
  console.log(`${k.padEnd(20)} ${String(a[k]).padStart(6)} ${String(b[k]).padStart(9)}   ${flecha}`);
}
