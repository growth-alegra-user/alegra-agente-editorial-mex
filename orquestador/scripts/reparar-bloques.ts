#!/usr/bin/env node
/**
 * Repara entradas publicadas para que se puedan editar bloque por bloque.
 *
 * Qué arregla:
 *  - Entradas guardadas como una sola pieza de HTML (cero bloques): el editor
 *    las muestra como un bloque gigante donde no se puede hacer clic en un
 *    párrafo ni en un H2. Se convierten a bloques nativos (párrafos y
 *    encabezados) y los componentes con estilo propio quedan en bloques HTML.
 *  - El índice del plugin (`ez-toc`) guardado dentro del contenido: el plugin
 *    lo vuelve a generar al mostrarse, así que la copia escrita solo estorba
 *    (+6.000 caracteres de HTML que el editor selecciona al abrir).
 *
 * Garantías:
 *  - Por defecto NO escribe: hay que pasar `--aplicar`.
 *  - Respaldo del contenido anterior en `data/backups-bloques/` antes de tocar.
 *  - El texto visible no cambia: se compara el texto de antes (sin el índice)
 *    con el de después y, si difiere en un solo carácter, no se escribe.
 *  - Solo se envía `content`: título, extracto, slug, categorías, imagen y
 *    Rank Math quedan como están.
 *
 * Uso:
 *   node scripts/reparar-bloques.ts --market=mx --slug=buzon-imss
 *   node scripts/reparar-bloques.ts --market=mx --slug=buzon-imss --aplicar
 *   node scripts/reparar-bloques.ts --market=mx --lista --recientes=12
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadEnv, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { trocear } from '../src/drafts/gutenberg.ts';

loadEnv();

const arg = (n: string): string | null => {
  const p = process.argv.find((a) => a.startsWith(`--${n}=`));
  return p ? p.slice(n.length + 3) : null;
};
const flag = (n: string): boolean => process.argv.includes(`--${n}`);

const marketId = arg('market') ?? 'mx';
const aplicar = flag('aplicar');
const lista = flag('lista');
const recientes = Number(arg('recientes') ?? 12);

const { markets } = loadMarkets(join(ROOT, 'config', 'markets'));
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);
if (!cfg) {
  console.error(`sin credenciales de WordPress para ${marketId}`);
  process.exit(1);
}
const auth = { Authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}` };
const base = `${cfg.baseUrl}/wp-json/wp/v2`;

type Post = { id: number; slug: string; modified: string; content: { raw?: string } };

async function leer(slug: string): Promise<Post | null> {
  const r = await fetch(`${base}/posts?slug=${encodeURIComponent(slug)}&context=edit&_fields=id,slug,modified,content`, {
    headers: { ...auth, 'User-Agent': 'curl/8.7.1' },
  });
  if (!r.ok) throw new Error(`GET ${slug}: HTTP ${r.status}`);
  const filas = (await r.json()) as Post[];
  return filas[0] ?? null;
}

async function recientesDelMercado(n: number): Promise<Post[]> {
  const r = await fetch(`${base}/posts?context=edit&per_page=${n}&orderby=modified&order=desc&_fields=id,slug,modified,content`, {
    headers: { ...auth, 'User-Agent': 'curl/8.7.1' },
  });
  if (!r.ok) throw new Error(`GET lista: HTTP ${r.status}`);
  return (await r.json()) as Post[];
}

/** Quita el `<div id="ez-toc-container">…</div>` con conteo de profundidad. */
function sinIndice(html: string): { html: string; quitado: boolean } {
  const marca = html.search(/<div[^>]*id="ez-toc-container"/i);
  if (marca === -1) return { html, quitado: false };

  // El div abre en `marca`: se avanza contando <div> y </div> hasta cerrarlo.
  let i = marca;
  let prof = 0;
  let fin = -1;
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = marca;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    prof += m[0].startsWith('</') ? -1 : 1;
    if (prof === 0) {
      fin = m.index + m[0].length;
      break;
    }
  }
  if (fin === -1) return { html, quitado: false };

  let limpio = html.slice(0, marca) + html.slice(fin);

  // Si el bloque `wp:html` que lo contenía quedó vacío, se elimina entero.
  limpio = limpio.replace(/<!--\s*wp:html\s*-->\s*(?:<p>\s*<\/p>\s*)?<!--\s*\/wp:html\s*-->/g, '');
  return { html: limpio.replace(/\n{3,}/g, '\n\n'), quitado: true };
}

/** Texto visible normalizado: es lo que no puede cambiar. */
const texto = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * HTML plano → bloques, aceptando las clases que WordPress mismo escribe.
 *
 * El conversor del pipeline (`htmlABloques`) solo vuelve nativo lo que no lleva
 * atributos, y está bien para contenido recién generado. Estas entradas vienen
 * de una pasada por el filtro de WordPress: sus párrafos y encabezados llevan
 * `class="wp-block-paragraph"` / `class="wp-block-heading"`, que es exactamente
 * lo que el editor espera para un bloque nativo. Aceptarlas convierte el
 * artículo en párrafos y H2 clicables; sin ellas todo quedaría en bloques HTML
 * y el problema seguiría igual.
 */
function htmlABloquesEditables(html: string): string {
  const clasesNativas: Record<string, string> = {
    'wp-block-paragraph': 'paragraph',
    'wp-block-heading': 'heading',
  };
  const salida: string[] = [];
  for (const t of trocear(html)) {
    if (t.clase === 'texto') {
      if (t.crudo.trim()) salida.push(`<!-- wp:html -->\n${t.crudo.trim()}\n<!-- /wp:html -->`);
      continue;
    }
    const nivel = /^h([1-6])$/.exec(t.tag);
    const esParrafo = t.tag === 'p';
    if (!nivel && !esParrafo) {
      salida.push(`<!-- wp:html -->\n${t.crudo}\n<!-- /wp:html -->`);
      continue;
    }
    // Atributos permitidos: ninguno, o solo la clase que WordPress usa.
    const soloClase = /^\s*class="([a-z0-9-]+)"\s*$/i.exec(t.atributos);
    const clase = soloClase?.[1] ?? '';
    const sinAtributos = t.atributos.trim() === '';
    const nativo = sinAtributos || clase in clasesNativas;
    if (!nativo) {
      salida.push(`<!-- wp:html -->\n${t.crudo}\n<!-- /wp:html -->`);
      continue;
    }
    const attrs = sinAtributos ? '' : ` {"className":"${clase}"}`;
    const claseHtml = sinAtributos ? '' : ` class="${clase}"`;
    if (nivel) {
      const etiqueta = `h${nivel[1]}`;
      salida.push(`<!-- wp:heading${attrs} -->\n<${etiqueta}${claseHtml}>${t.interior}</${etiqueta}>\n<!-- /wp:heading -->`);
    } else {
      salida.push(`<!-- wp:paragraph${attrs} -->\n<p${claseHtml}>${t.interior}</p>\n<!-- /wp:paragraph -->`);
    }
  }
  return salida.join('\n\n');
}

const contar = (html: string): { nativos: number; html: number } => ({
  nativos: (html.match(/<!--\s*wp:(paragraph|heading|list|table|image|columns|group)\b/g) ?? []).length,
  html: (html.match(/<!--\s*wp:html\b/g) ?? []).length,
});

async function reparar(p: Post): Promise<{ ok: boolean; motivo: string; antes: string; despues: string }> {
  const antes = p.content.raw ?? '';
  const sinToc = sinIndice(antes);
  // Si ya tiene bloques (solo sobra el índice), no se reconvierte nada.
  const yaTieneBloques = /<!--\s*wp:/.test(sinToc.html);
  const despues = yaTieneBloques ? sinToc.html : htmlABloquesEditables(sinToc.html);

  if (texto(sinToc.html) !== texto(despues)) {
    return { ok: false, motivo: 'el texto cambiaría al convertir: no se escribe', antes, despues };
  }
  if (despues.trim() === antes.trim()) {
    return { ok: false, motivo: 'no hay nada que reparar', antes, despues };
  }

  const cAntes = contar(antes);
  const cDespues = contar(despues);
  const resumen =
    `nativos ${cAntes.nativos} → ${cDespues.nativos} · html ${cAntes.html} → ${cDespues.html}` +
    `${sinToc.quitado ? ' · índice incrustado eliminado' : ''}`;

  if (!aplicar) return { ok: true, motivo: `[dry-run] ${resumen}`, antes, despues };

  mkdirSync(join(ROOT, 'data', 'backups-bloques'), { recursive: true });
  const sello = new Date().toISOString().replace(/[:.]/g, '-');
  writeFileSync(
    join(ROOT, 'data', 'backups-bloques', `${marketId}-${p.slug}-${sello}.json`),
    JSON.stringify({ id: p.id, slug: p.slug, modified: p.modified, content: antes }, null, 2),
    'utf8',
  );

  const r = await fetch(`${base}/posts/${p.id}`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json', 'User-Agent': 'curl/8.7.1' },
    body: JSON.stringify({ content: despues }),
  });
  const cuerpo = await r.text();
  if (!r.ok) return { ok: false, motivo: `POST ${p.id}: HTTP ${r.status} ${cuerpo.slice(0, 200)}`, antes, despues };

  const devuelto = JSON.parse(cuerpo) as { slug?: string; link?: string };
  if (devuelto.slug && devuelto.slug !== p.slug) {
    return { ok: false, motivo: `⚠ el slug cambió a «${devuelto.slug}» — revisar de inmediato`, antes, despues };
  }
  return { ok: true, motivo: `escrito · ${resumen}`, antes, despues };
}

const pendientes = (p: Post): boolean => {
  const raw = p.content.raw ?? '';
  return /id="ez-toc-container"/i.test(raw) || !/<!--\s*wp:/.test(raw);
};

const objetivos = lista
  ? (await recientesDelMercado(recientes)).filter(pendientes)
  : await (async (): Promise<Post[]> => {
      const slug = arg('slug');
      if (!slug) {
        console.error('falta --slug=<slug> o --lista');
        process.exit(1);
      }
      const p = await leer(slug);
      if (!p) {
        console.error(`no existe la entrada «${slug}» en ${marketId.toUpperCase()}`);
        process.exit(1);
      }
      return [p];
    })();

if (objetivos.length === 0) {
  console.log('nada pendiente en la lista');
  process.exit(0);
}

console.log(`${aplicar ? 'APLICANDO' : 'DRY-RUN'} · ${objetivos.length} entrada(s) · ${marketId.toUpperCase()}\n`);
let fallos = 0;
for (const p of objetivos) {
  const r = await reparar(p);
  console.log(`${r.ok ? '✔' : '✖'} ${p.slug} — ${r.motivo}`);
  if (!r.ok) fallos += 1;
}
console.log(`\n${objetivos.length - fallos} lista(s) · ${fallos} con problema`);
if (!aplicar) console.log('nada escrito: añade --aplicar para ejecutar');
