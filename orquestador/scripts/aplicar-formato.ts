/**
 * Aplica el formato visual de la guía IE a una entrada publicada.
 *
 * Añade:
 *   - respuesta rápida (guía 5.1), antes del primer H2
 *   - datos clave (guía 5.2), después del primer H2 y de su primer párrafo,
 *     con la cita de la fuente al pie del bloque
 *
 * Sin `--publicar` solo prepara y verifica. Con `--publicar` escribe el
 * contenido en WordPress —y solo el contenido—: no toca título, extracto, slug
 * ni meta, así que Rank Math no puede reescribir el slug.
 *
 *   node scripts/aplicar-formato.ts --market=mx --url=<slug> \
 *     [--respuesta] [--keyword="..."] \
 *     [--fuente-url=...] [--fuente-nombre=...] \
 *     [--desde-respaldo=data/respaldos/<archivo>.html] [--publicar]
 */
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnv, ROOT } from '../src/auth.ts';
import { llmConfigFromEnv } from '../src/llm/client.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { guardedFetch } from '../src/connectors/guard.ts';
import { fetchLivePost } from '../src/drafts/intervene.ts';
import { revisarHtml } from '../src/drafts/integridad.ts';
import { diagnosticarFormato, resumenFormato } from '../src/drafts/formato.ts';
import { datosClave, respuestaRapida } from '../src/drafts/componentes-guia.ts';
import { textoConservado } from '../src/drafts/paseFormato.ts';
import { generarFicha, textoPlano } from '../src/llm/ficha.ts';
import { coberturaDeTexto, generarRespuestaRapida, insertarRespuestaRapida } from '../src/llm/respuesta.ts';

loadEnv();

const arg = (nombre: string): string | undefined => {
  const prefijo = `--${nombre}=`;
  return process.argv
    .slice(2)
    .find((a) => a.startsWith(prefijo))
    ?.slice(prefijo.length)
    .trim();
};
const flag = (nombre: string): boolean => process.argv.slice(2).includes(`--${nombre}`);

const marketId = (arg('market') ?? '').toLowerCase();
const url = arg('url');
if (!marketId || !url) {
  console.error(
    'Uso: node scripts/aplicar-formato.ts --market=<mx|pa|ve> --url=<slug> [--respuesta] [--keyword=...] [--publicar]',
  );
  process.exit(2);
}

const keyword = arg('keyword') ?? '';
const fuenteUrl = arg('fuente-url') ?? '';
const fuenteNombre = arg('fuente-nombre') ?? '';
const desdeRespaldo = arg('desde-respaldo');

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);
if (!cfg) {
  console.error(`Sin credenciales de WordPress para ${marketId}`);
  process.exit(2);
}

const slug = url.includes('://') ? (new URL(url).pathname.split('/').filter(Boolean).pop() ?? '') : url;
const vivo = await fetchLivePost(cfg, slug, market.wpPostTypes);
if (!vivo) {
  console.error(`No se encontró la entrada «${slug}» en ${marketId}`);
  process.exit(1);
}

// Punto de partida: el HTML vivo o un respaldo, para rehacer una aplicación
// anterior sin acumular bloques.
const base = desdeRespaldo ? readFileSync(desdeRespaldo, 'utf8') : vivo.content;

console.log(`FORMATO · ${marketId.toUpperCase()} · ${slug} · id ${vivo.id}`);
const diagnostico = diagnosticarFormato(base);
console.log(`  ${resumenFormato(diagnostico)}`);

// ── Bloques ─────────────────────────────────────────────────────────────────
const propuesta = await generarFicha(llmConfigFromEnv(), vivo.title, textoPlano(base));
const items = propuesta.ok ? propuesta.items : [];
if (!propuesta.ok) {
  console.log(`  sin datos clave: ${propuesta.error}`);
  if (propuesta.descartados.length > 0) {
    console.log(`  descartados (no están en el texto): ${propuesta.descartados.join(' · ')}`);
  }
}

let bloqueDatos =
  items.length >= 2
    ? datosClave(items, {
        ...(fuenteUrl && fuenteNombre
          ? {
              fuente: {
                nombre: fuenteNombre,
                url: fuenteUrl,
                fecha: new Date().toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }),
              },
            }
          : {}),
      })
    : '';

let bloqueRespuesta = '';
if (flag('respuesta')) {
  const rr = await generarRespuestaRapida(llmConfigFromEnv(), vivo.title, keyword, textoPlano(base));
  if (!rr.ok) {
    console.log(`  respuesta rápida: NO se añade — ${rr.motivos.join(' · ')}`);
    if (rr.respuesta) console.log(`    propuesta descartada: «${rr.respuesta.slice(0, 160)}»`);
  } else {
    bloqueRespuesta = respuestaRapida(rr.respuesta, rr.aclaracion);
    const cob = Math.round(coberturaDeTexto(`${rr.respuesta} ${rr.aclaracion}`, textoPlano(base)) * 100);
    console.log(
      `  respuesta rápida: ${rr.respuesta.split(/\s+/).length} palabras · ${cob} % de sus palabras están en el artículo`,
    );
    console.log(`    «${rr.respuesta}»`);
  }
}

if (!bloqueDatos && !bloqueRespuesta) {
  console.log('  nada que aplicar');
  process.exit(0);
}

// ── Colocación, en el orden de la guía (sección 4) ──────────────────────────
/** 5.2: después del primer H2 y de su primer párrafo. */
const insertarDatos = (html: string, bloque: string): string => {
  const h2 = html.search(/<h2\b/i);
  if (h2 < 0) return `${html}\n\n${bloque}`;
  const cierre = html.indexOf('</p>', h2);
  const corte = cierre >= 0 ? cierre + 4 : html.indexOf('>', h2) + 1;
  return `${html.slice(0, corte)}\n\n${bloque}\n\n${html.slice(corte)}`;
};

let htmlNuevo = base;
// Idempotente: si el bloque ya está en el artículo, no se duplica.
const yaTieneDatos = /aria-labelledby="datos-clave-titulo"/i.test(base);
const yaTieneRespuesta = /aria-label="Respuesta rápida"/i.test(base);
if (yaTieneRespuesta) console.log('  la respuesta rápida ya está en el artículo: no se duplica');
if (yaTieneDatos) console.log('  los datos clave ya están en el artículo: no se duplican');
if (bloqueRespuesta && !yaTieneRespuesta) htmlNuevo = insertarRespuestaRapida(htmlNuevo, bloqueRespuesta);
if (bloqueDatos && !yaTieneDatos) htmlNuevo = insertarDatos(htmlNuevo, bloqueDatos);
if (bloqueRespuesta && yaTieneRespuesta) bloqueRespuesta = '';
if (bloqueDatos && yaTieneDatos) bloqueDatos = '';

// ── Comprobaciones antes de escribir nada ───────────────────────────────────
const norm = (t: string): string =>
  textoPlano(t)
    .toLowerCase()
    .replace(/[^a-z0-9%.,$/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const original = norm(base);
const nuevo = norm(htmlNuevo);
const marca = original.slice(0, Math.min(400, original.length));

const problemasAntes = revisarHtml(base).problemas;
const problemasDespues = revisarHtml(htmlNuevo).problemas;
const problemasNuevos = problemasDespues.filter((x) => !problemasAntes.includes(x));

const comprobaciones: Array<{ nombre: string; ok: boolean; detalle: string }> = [
  {
    nombre: 'no se pierde texto',
    ok: textoConservado(base, htmlNuevo) && nuevo.length >= original.length,
    detalle: `${original.length} → ${nuevo.length} caracteres de texto`,
  },
  {
    nombre: 'HTML íntegro',
    ok: problemasNuevos.length === 0,
    detalle:
      problemasNuevos.length > 0
        ? problemasNuevos.join(' · ')
        : problemasAntes.length > 0
          ? `sin problemas nuevos (el original ya tenía ${problemasAntes.length})`
          : 'sin etiquetas desbalanceadas',
  },
  {
    nombre: 'un solo bloque de datos clave',
    ok: (htmlNuevo.match(/aria-labelledby="datos-clave-titulo"/gi) ?? []).length === (bloqueDatos ? 1 : 0),
    detalle: bloqueDatos ? 'bloque 5.2 añadido una vez' : 'sin datos clave',
  },
  {
    nombre: 'la respuesta va antes del primer H2',
    ok: bloqueRespuesta
      ? htmlNuevo.indexOf('aria-label="Respuesta rápida"') < htmlNuevo.search(/<h2\b/i)
      : true,
    detalle: bloqueRespuesta ? 'guía 5.1' : 'sin respuesta rápida',
  },
  {
    nombre: 'el dato existe en el artículo',
    ok: items.every((it) => textoPlano(base).toLowerCase().includes(it.value.toLowerCase().replace(/\$/g, ''))),
    detalle: `${items.length} dato(s) verificados contra el texto`,
  },
];

if (items.length > 0) {
  console.log('  datos clave:');
  for (const it of items) console.log(`    · ${it.value} — ${it.label}`);
}
console.log('  comprobaciones:');
for (const c of comprobaciones) console.log(`    ${c.ok ? '✓' : '✗'} ${c.nombre} — ${c.detalle}`);

const dir = join(ROOT, 'data', 'propuestas', `${marketId}-${slug}-formato`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'propuesta.html'), htmlNuevo, 'utf8');
writeFileSync(join(dir, 'datos-clave.json'), JSON.stringify(items, null, 2), 'utf8');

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
const tieneDatos = bloqueDatos
  ? Boolean(despues && /aria-labelledby="datos-clave-titulo"/i.test(despues.content))
  : true;
const tieneRespuesta = bloqueRespuesta
  ? Boolean(despues && /aria-label="Respuesta rápida"/i.test(despues.content))
  : true;
const conservaTexto = Boolean(despues && textoConservado(base, despues.content));

// La colocación se comprueba en lo publicado, no en lo que creemos haber enviado.
const posRespuesta = despues ? despues.content.indexOf('aria-label="Respuesta rápida"') : -1;
const posH2 = despues ? despues.content.search(/<h2\b/i) : -1;
const posDatos = despues ? despues.content.indexOf('aria-labelledby="datos-clave-titulo"') : -1;
const ordenOk =
  (!bloqueRespuesta || (posRespuesta >= 0 && posRespuesta < posH2)) && (!bloqueDatos || posDatos > posH2);

console.log(
  `  aplicado: datos clave ${tieneDatos ? 'presente' : 'NO presente'} · respuesta ${tieneRespuesta ? 'presente' : 'NO presente'} · texto original ${conservaTexto ? 'conservado' : 'ALTERADO'}`,
);
console.log(
  `  orden: respuesta ${posRespuesta} < primer H2 ${posH2} < datos clave ${posDatos} → ${ordenOk ? 'correcto' : 'REVISAR'}`,
);
console.log(`  slug: ${despues?.slug ?? '?'} (intacto) · ${despues?.link ?? ''}`);
if (!tieneDatos || !tieneRespuesta || !conservaTexto || !ordenOk) process.exit(1);
