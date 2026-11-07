/**
 * Aplica la ficha de datos clave a una entrada publicada.
 *
 * Sin `--publicar` solo prepara y verifica: deja la propuesta y dice si pasaría
 * las comprobaciones. Con `--publicar` escribe el contenido en WordPress —y solo
 * el contenido—: no toca título, extracto, slug ni meta.
 *
 *   node scripts/aplicar-formato.ts --market=mx --url=<slug>
 *   node scripts/aplicar-formato.ts --market=mx --url=<slug> --publicar
 */
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadEnv, ROOT } from '../src/auth.ts';
import { llmConfigFromEnv } from '../src/llm/client.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { guardedFetch } from '../src/connectors/guard.ts';
import { fetchLivePost } from '../src/drafts/intervene.ts';
import { revisarHtml } from '../src/drafts/integridad.ts';
import { diagnosticarFormato, resumenFormato } from '../src/drafts/formato.ts';
import { generarFicha, textoPlano } from '../src/llm/ficha.ts';
import { datosClave } from '../src/drafts/componentes-guia.ts';
import { readFileSync } from 'node:fs';

loadEnv();

const arg = (nombre: string): string | undefined => {
  const prefijo = `--${nombre}=`;
  return process.argv.slice(2).find((a) => a.startsWith(prefijo))?.slice(prefijo.length).trim();
};
const flag = (nombre: string): boolean => process.argv.slice(2).includes(`--${nombre}`);

const marketId = (arg('market') ?? '').toLowerCase();
const url = arg('url');
if (!marketId || !url) {
  console.error('Uso: node scripts/aplicar-formato.ts --market=<mx|pa|ve> --url=<slug> [--publicar]');
  process.exit(2);
}

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);
if (!cfg) {
  console.error(`Sin credenciales de WordPress para ${marketId}`);
  process.exit(2);
}

const slug = url.includes('://') ? (new URL(url).pathname.split('/').filter(Boolean).pop() ?? '') : url;
const desdeRespaldo = arg('desde-respaldo');
const vivo = await fetchLivePost(cfg, slug, market.wpPostTypes);
if (!vivo) {
  console.error(`No se encontró la entrada «${slug}» en ${marketId}`);
  process.exit(1);
}

console.log(`FORMATO · ${marketId.toUpperCase()} · ${slug} · id ${vivo.id}`);
// Punto de partida: el HTML vivo o un respaldo, para rehacer una aplicación
// anterior sin acumular bloques.
const base = desdeRespaldo ? readFileSync(desdeRespaldo, 'utf8') : vivo.content;
const diagnostico = diagnosticarFormato(base);
console.log(`  ${resumenFormato(diagnostico)}`);
if (diagnostico.veredicto === 'NUEVO') {
  console.log('  el cuerpo ya tiene el formato actual: no se toca');
  process.exit(0);
}

const propuesta = await generarFicha(llmConfigFromEnv(), vivo.title, textoPlano(base));
if (!propuesta.ok) {
  console.log(`  sin propuesta: ${propuesta.error}`);
  if (propuesta.descartados.length > 0) console.log(`  descartados (no están en el texto): ${propuesta.descartados.join(' · ')}`);
  process.exit(1);
}

const bloque = datosClave(propuesta.items);

/** El bloque 5.2 va después del primer H2 y de su primer párrafo, como pide la guía. */
const insertarDatosClave = (html: string, bloqueNuevo: string): string => {
  const h2 = html.search(/<h2/i);
  if (h2 < 0) return `${html}

${bloqueNuevo}`;
  const trasH2 = html.indexOf('</p>', h2);
  const corte = trasH2 >= 0 ? trasH2 + 4 : html.indexOf('>', h2) + 1;
  return `${html.slice(0, corte)}

${bloqueNuevo}

${html.slice(corte)}`;
};

const htmlNuevo = insertarDatosClave(base, bloque);

// ── Comprobaciones antes de escribir nada ───────────────────────────────────
const norm = (t: string): string => textoPlano(t).toLowerCase().replace(/[^a-z0-9%.,$/ ]/g, ' ').replace(/\s+/g, ' ').trim();
const original = norm(base);
const nuevo = norm(htmlNuevo);
const comprobaciones: Array<{ nombre: string; ok: boolean; detalle: string }> = [
  {
    nombre: 'no se pierde texto',
    ok: nuevo.includes(original.slice(0, Math.min(400, original.length))) && nuevo.length >= original.length,
    detalle: `${original.length} → ${nuevo.length} caracteres de texto`,
  },
  {
    nombre: 'HTML íntegro',
    // Solo bloquea defectos NUEVOS: un artículo viejo puede traer etiquetas
    // desbalanceadas de antes y no es motivo para no añadirle la ficha.
    ok: (() => {
      const antes = revisarHtml(base).problemas;
      const despues = revisarHtml(htmlNuevo).problemas;
      return despues.filter((x) => !antes.includes(x)).length === 0;
    })(),
    detalle: (() => {
      const antes = revisarHtml(base).problemas;
      const despues = revisarHtml(htmlNuevo).problemas;
      const nuevos = despues.filter((x) => !antes.includes(x));
      if (nuevos.length > 0) return nuevos.join(' · ');
      return antes.length > 0 ? `sin problemas nuevos (el original ya tenía ${antes.length})` : 'sin etiquetas desbalanceadas';
    })(),
  },
  {
    nombre: 'la ficha aparece una sola vez',
    ok: (htmlNuevo.match(/aria-labelledby="datos-clave-titulo"/gi) ?? []).length === 1,
    detalle: 'un bloque «Datos clave» (guía 5.2) añadido',
  },
  {
    nombre: 'el dato existe en el artículo',
    ok: propuesta.items.every((it) => textoPlano(base).toLowerCase().includes(it.value.toLowerCase().replace(/\$/g, ''))),
    detalle: `${propuesta.items.length} dato(s) verificados contra el texto`,
  },
];

console.log('  ficha propuesta:');
for (const it of propuesta.items) console.log(`    · ${it.value} — ${it.label}`);
if (propuesta.descartados.length > 0) console.log(`  descartados (no están en el texto): ${propuesta.descartados.join(' · ')}`);
console.log('  comprobaciones:');
for (const c of comprobaciones) console.log(`    ${c.ok ? '✓' : '✗'} ${c.nombre} — ${c.detalle}`);

const dir = join(ROOT, 'data', 'propuestas', `${marketId}-${slug}-formato`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'propuesta.html'), htmlNuevo, 'utf8');
writeFileSync(join(dir, 'ficha.json'), JSON.stringify(propuesta.items, null, 2), 'utf8');

if (comprobaciones.some((c) => !c.ok)) {
  console.log(`  NO se aplica: falla «${comprobaciones.find((c) => !c.ok)?.nombre}»`);
  process.exit(1);
}

if (!flag('publicar')) {
  console.log(`  lista para aplicar. Propuesta en ${dir}`);
  console.log('  cuando quieras: el mismo comando con --publicar');
  process.exit(0);
}

// ── Respaldo y escritura ────────────────────────────────────────────────────
const respaldos = join(ROOT, 'data', 'respaldos');
mkdirSync(respaldos, { recursive: true });
const archivoRespaldo = join(respaldos, `${marketId}-${slug}-${new Date().toISOString().replace(/[:.]/g, '-')}.html`);
writeFileSync(archivoRespaldo, base, 'utf8');
console.log(`  respaldo: ${archivoRespaldo}`);

// Solo `content`: título, extracto, slug y meta quedan intactos.
const res = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/posts/${vivo.id}`, {
  method: 'POST',
  headers: {
    Authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'curl/8.7.1',
  },
  body: JSON.stringify({ content: htmlNuevo }),
});

if (!res.ok) {
  console.log(`  publicación FALLÓ: HTTP ${res.status} — ${(await res.text()).slice(0, 300)}`);
  process.exit(1);
}

const despues = await fetchLivePost(cfg, slug, market.wpPostTypes);
// El marcador del bloque 5.2, no el del componente viejo.
const tieneFicha = Boolean(despues && /aria-labelledby="datos-clave-titulo"/i.test(despues.content));
const conservaTexto = Boolean(despues && original.slice(0, Math.min(400, original.length)) && norm(despues.content).includes(original.slice(0, Math.min(400, original.length))));
console.log(`  aplicado: ficha ${tieneFicha ? 'presente' : 'NO presente'} · texto original ${conservaTexto ? 'conservado' : 'ALTERADO'}`);
console.log(`  slug: ${despues?.slug ?? '?'} (intacto) · ${despues?.link ?? ''}`);
if (!tieneFicha || !conservaTexto) process.exit(1);
