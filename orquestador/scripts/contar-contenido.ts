/**
 * Conteo corregido: solo post_content (no menú, ni tema, ni relacionados).
 *   node scripts/contar-contenido.ts <slug> <mercado> [postType]
 */
import { loadEnv } from '../src/auth.ts';
loadEnv();

const [, , slugArg, mk = 'mexico', tipo = 'posts'] = process.argv;
const slug = slugArg ?? '';
const U = process.env.WP_USER ?? '';
const P = process.env.WP_APP_PASSWORD ?? '';
const auth = { Authorization: `Basic ${Buffer.from(`${U}:${P}`).toString('base64')}` };
const base = `https://blog.alegra.com/${mk}/wp-json/wp/v2/${tipo}`;

const r = await fetch(`${base}?slug=${encodeURIComponent(slug)}&status=publish&context=edit&_fields=id,link,title,content,modified_gmt`, { headers: auth });
const filas = (await r.json()) as Array<{ id: number; link: string; title: { rendered: string }; content: { rendered: string }; modified_gmt: string }>;
const p = filas[0];
if (!p) {
  console.log(`no se encontró ${slug} en ${mk}`);
  process.exit(1);
}

const html = p.content.rendered;
const n = (re: RegExp): number => (html.match(re) ?? []).length;
console.log(`${mk}/${slug} · post ${p.id} · modificado ${p.modified_gmt}`);
console.log(`POST_CONTENT: ${html.length} caracteres`);
console.log(`  H1 ${n(/<h1/gi)} · H2 ${n(/<h2/gi)} · H3 ${n(/<h3/gi)}`);
console.log(`  tablas ${n(/<table/gi)} · filas ${n(/<tr/gi)} · listas ${n(/<(ul|ol)/gi)} · imágenes ${n(/<img/gi)}`);
console.log(`  iframes ${n(/<iframe/gi)} · formularios ${n(/<form/gi)} · shortcodes ${n(/\[[a-z_]{3,}[^\]]*\]/gi)}`);
console.log(`  enlaces internos ${n(/href="https:\/\/blog\.alegra\.com/gi)} · fuentes oficiales ${n(/href="[^"]*(sat\.gob\.mx|dgi\.mef\.gob\.pa|seniat\.gob\.ve|dof\.gob\.mx)[^"]*"/gi)}`);
