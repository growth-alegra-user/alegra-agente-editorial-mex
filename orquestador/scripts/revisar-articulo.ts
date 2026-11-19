#!/usr/bin/env node
/**
 * REVISIÓN DE UN ARTÍCULO PUBLICADO CONTRA LOS CONTROLES DE REVISIÓN.
 *
 * No modifica ni publica nada: lee el artículo, lo pasa por los criterios de
 * `config/editorial/controles.json` y devuelve hallazgos con la frase original, el
 * problema, la corrección y el fundamento. Después comprueba, con código, dos
 * cosas que el modelo no puede decidir:
 *   - que la frase que cita existe literalmente en el artículo;
 *   - que la cita legal que da aparece en el texto de la fuente, cuando la fuente
 *     se puede leer. Si es un PDF o no hay acceso, el hallazgo queda marcado como
 *     «no comprobable» en vez de darlo por bueno.
 *
 * Uso:
 *   node scripts/revisar-articulo.ts --url=https://blog.alegra.com/mexico/que-son-las-remisiones/ --market=mx
 *   node scripts/revisar-articulo.ts --slug=que-son-las-remisiones --market=mx --guardar
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadEnv, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { loadCatalog } from '../src/jobs/research.ts';
import { cargarControles, bloqueControles } from '../src/editorial/controles.ts';
import { leerFuente } from '../src/jobs/fuentes.ts';
import { complete, llmConfigFromEnv } from '../src/llm/client.ts';

loadEnv();

const arg = (n: string): string | null => {
  const p = process.argv.find((a) => a.startsWith(`--${n}=`));
  return p ? p.slice(n.length + 3) : null;
};
const flag = (n: string): boolean => process.argv.includes(`--${n}`);

const marketId = arg('market') ?? 'mx';
const url = arg('url');
const slug = arg('slug');
if (!url && !slug) {
  console.error('falta --url=<url publicada> o --slug=<slug>');
  process.exit(1);
}

const { markets } = loadMarkets(join(ROOT, 'config', 'markets'));
const market = getMarket(markets, marketId);

// ── El artículo ─────────────────────────────────────────────────────────────
const objetivo =
  url ?? `${(process.env[`WP_${market.wpSiteKey}_BASE_URL`] ?? `https://${market.host}${market.basePath}`).replace(/\/+$/, '')}/${slug}/`;

const res = await fetch(objetivo, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126.0' }, redirect: 'follow' });
if (!res.ok) {
  console.error(`no se pudo leer el artículo: HTTP ${res.status} ${objetivo}`);
  process.exit(1);
}
const pagina = await res.text();

/** Cuerpo del artículo: del primer H1 al cierre del contenedor de contenido. */
const cuerpoHtml = (() => {
  const inicio = pagina.search(/<h1/i);
  const desde = inicio >= 0 ? pagina.slice(inicio) : pagina;
  const fin = desde.search(/Artículos relacionados|Compartir en|Ir al principio/i);
  return fin > 0 ? desde.slice(0, fin) : desde.slice(0, 120_000);
})();
const texto = cuerpoHtml
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&[a-z#0-9]+;/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

console.log(`artículo: ${objetivo}`);
console.log(`caracteres de texto: ${texto.length}`);

// ── Controles y catálogo ────────────────────────────────────────────────────
const controles = cargarControles(join(ROOT, 'config', 'editorial'), marketId);
const bloque = bloqueControles(controles, marketId);
const catalogo = loadCatalog(join(ROOT, 'config', 'official-sources'), marketId);
const fuentesLista = catalogo
  .map((f) => `- ${f.id}: ${f.institution} — ${f.url}\n  cubre: ${(f.covers ?? []).join(', ')}`)
  .join('\n');

const SISTEMA = `Eres revisor de exactitud normativa del blog de Inteligencia Empresarial de Alegra (${marketId.toUpperCase()}).
Recibes un artículo publicado y los criterios de revisión de su mercado. Tu tarea NO es reescribirlo: es señalar
las afirmaciones que no se sostienen.

Para cada hallazgo devuelve:
- "frase": copia LITERAL de la frase del artículo que tiene el problema, tal como aparece (sin corregirla).
- "problema": qué está mal, en una línea (confusión de documentos, país, vigencia, alcance, excepción, cifra sin fuente…).
- "correccion": qué debería decir, en una línea. No inventes cifras ni fechas.
- "fundamento": { "fuente": url del catálogo que lo respalda, "referencia": artículo/regla concreta, "cita": fragmento literal de la ley o guía que sostiene la corrección }.
- "comprobable": "si" si la cita está en una fuente que se puede leer; "no" si depende de un texto que no puedes comprobar; "pendiente" si hace falta revisión humana.

Reglas duras:
- Si no puedes citar el texto exacto que respalda la corrección, "comprobable" no puede ser "si".
- No conviertas una fuente parcial ni un tema pendiente en una regla confirmada.
- No propongas correcciones de estilo ni de SEO: solo exactitud normativa.
- Si el artículo está correcto en un punto, no lo incluyas.

Devuelve SOLO este JSON:
{"hallazgos":[{"frase":"...","problema":"...","correccion":"...","fundamento":{"fuente":"...","referencia":"...","cita":"..."},"comprobable":"si|no|pendiente"}]}`;

const USUARIO = [
  bloque,
  '',
  'FUENTES OFICIALES DEL MERCADO (solo puedes usar estas):',
  fuentesLista,
  '',
  'ARTÍCULO PUBLICADO:',
  texto.slice(0, 22_000),
].join('\n');

const cfg = llmConfigFromEnv();
console.log(`modelo: ${cfg.alias} · controles: ${controles.generales.length} generales + ${controles.mercado.length} de ${marketId.toUpperCase()}`);

// El alias razona antes de responder: el techo debe cubrir razonamiento MÁS la
// respuesta. Con 2.400 el modelo gastó todo pensando y no escribió nada.
const maxTokens = Number(arg('maxTokens') ?? 12_000);
const r = await complete(cfg, { system: SISTEMA, user: USUARIO, level: 'low', json: true, temperature: 0, maxTokens });
console.log(`tokens: entrada ${r.usage?.promptTokens ?? 0} · salida ${r.usage?.completionTokens ?? 0} · razonamiento ${r.usage?.reasoningTokens ?? 0}`);
if (!r.ok) {
  console.error(`la revisión falló: ${r.error}`);
  process.exit(1);
}

const json = (() => {
  const t = r.text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  try {
    return JSON.parse(t.slice(a, b + 1)) as { hallazgos?: Array<Record<string, never>> };
  } catch {
    return null;
  }
})();
if (!json || !Array.isArray(json.hallazgos)) {
  console.error('el modelo no devolvió JSON válido');
  console.error(r.text.slice(0, 600));
  process.exit(1);
}

// ── Comprobación de lo que el modelo afirma ─────────────────────────────────
type Hallazgo = {
  frase: string;
  problema: string;
  correccion: string;
  fundamento: { fuente?: string; referencia?: string; cita?: string };
  comprobable: 'si' | 'no' | 'pendiente';
};

const norm = (t: string): string =>
  t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const textoNorm = norm(texto);

const lecturas = new Map<string, Awaited<ReturnType<typeof leerFuente>>>();
const hallazgos = json.hallazgos as unknown as Hallazgo[];

console.log(`\nhallazgos: ${hallazgos.length}\n`);
const filas: Array<Record<string, unknown>> = [];

for (const [i, h] of hallazgos.entries()) {
  const fraseEnArticulo = textoNorm.includes(norm(h.frase ?? ''));
  const fuenteUrl = h.fundamento?.fuente ?? '';
  if (fuenteUrl && !lecturas.has(fuenteUrl)) lecturas.set(fuenteUrl, await leerFuente(fuenteUrl));
  const leida = fuenteUrl ? lecturas.get(fuenteUrl) : undefined;
  const cita = h.fundamento?.cita ?? '';
  const citaEnFuente =
    !cita || !leida
      ? null
      : leida.estado === 'texto'
        ? norm(leida.texto ?? '').includes(norm(cita))
        : null;

  const estado =
    !fraseEnArticulo
      ? 'frase no encontrada en el artículo'
      : citaEnFuente === true
        ? 'cita comprobada en la fuente'
        : leida?.estado === 'pdf'
          ? 'fuente en PDF: cita no comprobable en línea'
          : leida?.estado === 'sin_acceso'
            ? `sin acceso a la fuente (${leida.motivo})`
            : leida?.estado === 'no_existe'
              ? 'la fuente no existe'
              : citaEnFuente === false
                ? 'LA CITA NO APARECE EN LA FUENTE'
                : 'sin fuente que comprobar';

  console.log(`— ${i + 1}. [${estado}]`);
  console.log(`  frase:     «${h.frase}»`);
  console.log(`  problema:  ${h.problema}`);
  console.log(`  corrección:${h.correccion}`);
  console.log(`  fundamento: ${h.fundamento?.referencia ?? '—'} · ${fuenteUrl || 'sin fuente'}`);
  if (cita) console.log(`  cita:      «${cita.slice(0, 240)}${cita.length > 240 ? '…' : ''}»`);
  console.log('');

  filas.push({ ...h, estado, fraseEnArticulo, citaEnFuente });
}

const comprobadas = filas.filter((f) => f.estado === 'cita comprobada en la fuente').length;
const noComprobables = filas.filter((f) => String(f.estado).includes('no comprobable') || String(f.estado).includes('sin acceso')).length;
const inventadas = filas.filter((f) => String(f.estado).includes('NO APARECE') || String(f.estado).includes('no encontrada')).length;

console.log(
  `resumen: ${comprobadas} con cita comprobada · ${noComprobables} no comprobable(s) en línea · ${inventadas} con cita o frase no encontrada`,
);

if (flag('guardar')) {
  const dir = join(ROOT, 'data', 'revisiones');
  mkdirSync(dir, { recursive: true });
  const archivo = join(dir, `${marketId}-${(slug ?? url ?? 'articulo').replace(/[^a-z0-9]+/gi, '-')}-${new Date().toISOString().slice(0, 10)}.json`);
  writeFileSync(archivo, JSON.stringify({ url: objetivo, controles: controles.version, modelo: cfg.alias, filas }, null, 2), 'utf8');
  console.log(`guardado: ${archivo}`);
}
