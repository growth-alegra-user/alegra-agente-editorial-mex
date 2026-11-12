#!/usr/bin/env node
/**
 * RADAR DE NOVEDADES — corre solo el radar de un mercado.
 *
 * Útil para dos cosas:
 *   1. Ver qué titulares oficiales de hoy se consideran relevantes.
 *   2. Confirmar, antes de una corrida real, qué override se aplicaría y a qué URL.
 *
 * No escribe en WordPress y no publica. Solo lee fuentes, Search Console y el
 * artículo vivo, y guarda el resultado en data/estado/novedades/<mercado>.json
 * (salvo con --dry-run).
 *
 * Uso:
 *   node scripts/novedades.ts --market=mx [--dry-run] [--sin-modelo] [--limite=3]
 */

import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { fetchInventory, wpConfigFor } from '../src/connectors/wordpress.ts';
import { fetchLivePost } from '../src/drafts/intervene.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { normalizarUrl } from '../src/core/urls.ts';
import { construirPerfiles, marcarCanibalizacion } from '../src/jobs/atribucion.ts';
import { resolverCanibalizacion } from '../src/jobs/seleccion.ts';
import {
  aplicarNovedades,
  esRelevante,
  paginasCandidatas,
  parsearDofDia,
  parsearFuente,
  parsearGacetaParlamentaria,
  parsearListado,
  type ConfigNovedades,
  type Novedad,
  type PaginaCandidata,
} from '../src/jobs/novedades.ts';
import { evaluarNovedad, proponerArticuloNuevo } from '../src/llm/novedad.ts';
import { llmConfigFromEnv } from '../src/llm/client.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, d?: string): string => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : (d as string);
};
const flag = (k: string): boolean => args.includes(`--${k}`);

const marketId = get('market', 'mx');
const dryRun = flag('dry-run');
const sinModelo = flag('sin-modelo');
const now = new Date();

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const basePath = market.basePath || '/';
const ventana = windowEndingAt(reportingCutoff(now, 3), 90);

const rutaConfig = join(ROOT, 'config', 'novedades', `${marketId}.json`);
if (!existsSync(rutaConfig)) {
  console.error(`No hay config/novedades/${marketId}.json: el radar no está definido para este mercado.`);
  process.exit(1);
}
const config = JSON.parse(readFileSync(rutaConfig, 'utf8')) as ConfigNovedades;

console.log(`\n${marketId.toUpperCase()} · radar ${config.activo ? 'activo' : 'INACTIVO'}${config.motivo ? ` — ${config.motivo}` : ''}`);

if (!config.activo) {
  console.log('Sin fuente oficial verificable no se busca nada. El mercado sigue con Search Console.');
  process.exit(0);
}

// Perfiles del mercado: sin ellos no se puede vincular la novedad a una página.
const { token } = await getGscAccessToken(now);
const pagina90 = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window: ventana,
  dimensions: ['page', 'query'],
  pageContains: basePath,
  rowLimit: 25_000,
  maxRows: 25_000,
});
const wp = wpConfigFor(market);
const inventario = wp
  ? await (async () => {
      const inv = await fetchInventory(wp, { types: market.wpPostTypes });
      return inv.articles;
    })()
  : [];

const perfiles = resolverCanibalizacion(
  marcarCanibalizacion(
    construirPerfiles({
      actual: pagina90.rows
        .filter((r) => (r.page ?? '').length > 0 && (r.query ?? '').length > 0)
        .map((r) => ({ page: r.page as string, query: r.query as string, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
      previa: [],
      marketId,
      basePath,
      host: market.host,
      dias: 90,
      inventario: inventario.map((i) => ({ url: i.url, ...(i.modified ? { modified: i.modified } : {}), ...(i.type ? { type: i.type } : {}), ...(i.date ? { date: i.date } : {}) })),
    }),
  ),
);
console.log(`perfiles con datos: ${perfiles.length}`);

const leerArticulo = async (url: string): Promise<string | null> => {
  if (!wp) return null;
  const slug = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
  try {
    const vivo = await fetchLivePost(wp, slug, market.wpPostTypes);
    return vivo?.content ?? null;
  } catch {
    return null;
  }
};

// 1. Titulares del día (sin modelo), para ver qué entra y qué se descarta.
if (sinModelo) {
  for (const fuente of config.fuentes) {
    try {
      if (fuente.tipo === 'dof-dias' || fuente.tipo === 'gaceta-dias') {
        const dias = Math.min(7, Math.max(1, fuente.dias ?? 4));
        const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        let total = 0;
        const rel: Novedad[] = [];
        for (let i = 0; i < dias; i += 1) {
          const d = new Date(now.getTime() - 6 * 3_600_000 - i * 86_400_000);
          const fechaDia = d.toISOString().slice(0, 10);
          const url =
            fuente.tipo === 'dof-dias'
              ? `https://dof.gob.mx/index.php?year=${d.getUTCFullYear()}&month=${d.getUTCMonth() + 1}&day=${d.getUTCDate()}`
              : `https://gaceta.diputados.gob.mx/Gaceta/${fuente.legislatura ?? 66}/${d.getUTCFullYear()}/${meses[d.getUTCMonth()]}/${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}.html`;
          const res = await fetch(url, {
            headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120' },
            signal: AbortSignal.timeout(25_000),
          });
          if (!res.ok) continue;
          const bytes = new Uint8Array(await res.arrayBuffer());
          const cuerpo = new TextDecoder('iso-8859-1').decode(bytes);
          const items =
            fuente.tipo === 'dof-dias'
              ? parsearDofDia(cuerpo, `${fuente.nombre} ${fechaDia}`)
              : parsearGacetaParlamentaria(cuerpo, `${fuente.nombre} ${fechaDia}`, fechaDia, url);
          total += items.length;
          rel.push(...items.filter(esRelevante));
        }
        console.log(`\n${fuente.nombre}: ${total} titulares · ${rel.length} relevantes en ${dias} día(s)`);
        for (const n of rel.slice(0, 10)) {
          const cercanas = paginasCandidatas(n, perfiles);
          const link = cercanas[0] ? `${(cercanas[0].ratio * 100).toFixed(0)} % → ${cercanas[0].perfil.url.replace(/^https?:\/\/[^/]+/, '')}` : 'sin página parecida';
          console.log(`  · ${n.fecha ?? 's/f'} · ${n.titulo.slice(0, 95)} → ${link}`);
        }
        continue;
      }
      const res = await fetch(fuente.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120', Accept: 'application/rss+xml, application/json, text/html' },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        console.log(`\n${fuente.nombre}: HTTP ${res.status}`);
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      const latin = /iso-8859-1|windows-1252/i.test(res.headers.get('content-type') ?? '');
      const cuerpo = new TextDecoder(latin ? 'iso-8859-1' : 'utf-8').decode(bytes);
      const items = fuente.tipo === 'listado' ? parsearListado(cuerpo, fuente.nombre, fuente.url) : parsearFuente(fuente.tipo, cuerpo, fuente.nombre);
      const rel = items.filter(esRelevante);
      console.log(`\n${fuente.nombre}: ${items.length} titulares · ${rel.length} relevantes`);
      for (const n of rel.slice(0, 8)) {
        const cercanas = paginasCandidatas(n, perfiles);
        const link = cercanas[0] ? `${(cercanas[0].ratio * 100).toFixed(0)} % → ${cercanas[0].perfil.url.replace(/^https?:\/\/[^/]+/, '')}` : 'sin página parecida';
        console.log(`  · ${n.fecha ?? 's/f'} · ${n.titulo.slice(0, 90)} → ${link}`);
      }
      if (config.fuentes.indexOf(fuente) === 0 && config.fuentes.length > 1) {
        const muestra: Novedad | undefined = rel[0];
        if (muestra) console.log(`    (ejemplo de resumen: ${muestra.resumen.slice(0, 160)})`);
      }
    } catch (e) {
      console.log(`\n${fuente.nombre}: no se pudo leer (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  console.log('\n(sin modelo: no se evaluó ninguna novedad)');
  process.exit(0);
}

const llm = llmConfigFromEnv();
const rutaCache = join(ROOT, 'data', 'estado', 'novedades', `${marketId}.json`);

const r = await aplicarNovedades({
  market: marketId,
  perfiles,
  config: { ...config, maxLlamadas: Number(get('limite', String(config.maxLlamadas ?? 3))) },
  cachePath: rutaCache,
  manualPath: join(ROOT, 'data', 'entrada', 'novedades', `${marketId}.jsonl`),
  hoy: now,
  offline: false,
  leerArticulo,
  evaluar: ({ novedad, paginas }) => evaluarNovedad(llm, novedad, paginas),
  proponer: (novedad) => proponerArticuloNuevo(llm, novedad),
  guardar: !dryRun,
  log: (m) => console.log(m),
});

console.log(`\nleídas: ${r.revisadas} · candidatas: ${r.candidatas} · overrides aplicados: ${r.aplicadas.length}`);
for (const a of r.aplicadas) {
  console.log(`  ✔ ${a.url.replace(/^https?:\/\/[^/]+/, '')}`);
  console.log(`    dato: ${a.dato}`);
  console.log(`    cambio: ${a.cambio}`);
  console.log(`    fuente: ${a.fuenteNombre} · ${a.fuente}`);
}
for (const c of r.creaciones) {
  console.log(`  ✎ artículo nuevo: «${c.consulta}»`);
  console.log(`    por qué: ${c.motivo}`);
  console.log(`    fuente: ${c.fuenteNombre} · ${c.fuente}`);
}
for (const d of r.descartadas.slice(0, 10)) console.log(`  · descartada: ${d}`);
if (r.uso.llamadas > 0) console.log(`modelo: ${r.uso.llamadas} llamada(s) · ${r.uso.entrada + r.uso.salida} tokens`);

if (dryRun) {
  console.log('\n--dry-run: no se guardó el estado (la próxima corrida vuelve a evaluar).');
  // La caché se escribió dentro de aplicarNovedades; se restaura el archivo previo.
  // Para no complicar el flujo, se avisa y se deja dicho: con --dry-run se evalúa
  // igual, pero el override no se aplica al ciclo porque el proceso termina aquí.
}
console.log('\n(solo lectura sobre WordPress)');
