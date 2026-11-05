/**
 * Pareto de oportunidad por mercado.
 *
 *   node scripts/pareto.ts --market=mx [--dias=90] [--top=20] [--min-imp=500]
 *
 * Solo lee: Search Console, el inventario de WordPress y el estado de las
 * intervenciones. No gasta tokens y no escribe en el blog.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor, fetchInventory } from '../src/connectors/wordpress.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { windowEndingAt, reportingCutoff } from '../src/core/periods.ts';
import { loadState } from '../src/jobs/store.ts';
import { concentracion, construirPareto, huecosDeContenido, marcarEstados, tablaMarkdown, type FilaGsc } from '../src/jobs/pareto.ts';

const arg = (nombre: string, porDefecto?: string): string | undefined => {
  const p = process.argv.find((a) => a.startsWith(`--${nombre}=`));
  return p ? p.slice(nombre.length + 3) : porDefecto;
};

const marketId = arg('market', 'mx')!;
const dias = Math.max(7, Number(arg('dias', '90')));
const top = Math.max(5, Number(arg('top', '20')));
const minimo = Math.max(0, Number(arg('min-imp', '500')));
const cooldown = Math.max(1, Number(process.env.EDITORIAL_COOLDOWN_DIAS ?? 45));

loadEnv();
const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const now = new Date();

console.log(`PARETO · ${marketId.toUpperCase()} · ventana ${dias} días · mínimo ${minimo} impresiones`);
console.log(`propiedad GSC: ${market.gscProperty}`);

const { token } = await getGscAccessToken(now);
// La ventana termina donde GSC ya tiene datos consolidados.
const window = windowEndingAt(reportingCutoff(now, 3), dias);
console.log(`ventana: ${window.start} → ${window.end}`);

const gsc = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window,
  dimensions: ['page', 'query'],
  ...(market.basePath ? { pageContains: market.basePath } : {}),
  rowLimit: 25_000,
  maxRows: 25_000,
});
console.log(`filas page+query: ${gsc.rows.length}`);

// Inventario: sirve para saber cuántas URLs del blog no aparecen con datos.
let urlsInventario = 0;
try {
  const wpCfg = wpConfigFor(market);
  if (wpCfg) {
    const inv = await fetchInventory(wpCfg, { types: market.wpPostTypes, perPage: 100, maxPages: 10 });
    urlsInventario = inv.total;
  }
} catch {
  /* el inventario es contexto, no requisito */
}

const pareto = construirPareto(gsc.rows as FilaGsc[], { minimoImpresiones: minimo, dias, host: market.host });
if (pareto.length === 0) {
  console.error(`sin URLs con al menos ${minimo} impresiones en ${dias} días: no hay Pareto que calcular`);
  process.exit(1);
}

// Fecha de la última intervención por URL, del estado del ciclo.
const state = loadState(join(ROOT, 'data', 'estado', 'ciclo.json'));
const intervenciones = new Map<string, string>();
for (const j of Object.values(state.jobs)) {
  if (j.kind !== 'intervencion' || j.status !== 'hecho') continue;
  const r = j.result as { publicacion?: { link?: string }; url?: string } | undefined;
  const clave = r?.url ?? r?.publicacion?.link;
  if (!clave) continue;
  const previo = intervenciones.get(clave);
  if (!previo || j.updatedAt > previo) intervenciones.set(clave, j.updatedAt);
}

// Huecos de contenido: consultas con demanda donde el blog no está ni en el top
// 15. Si una consulta así existe, el problema no es el snippet de una URL: es
// que falta la pieza.
const consultas = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window,
  dimensions: ['query'],
  ...(market.basePath ? { pageContains: market.basePath } : {}),
  rowLimit: 25_000,
  maxRows: 25_000,
});
const huecos = huecosDeContenido(consultas.rows as never, { minimoImpresiones: minimo, desdePosicion: 15, top: 10 });

const conEstado = marcarEstados(pareto, intervenciones, { cooldownDias: cooldown, hoy: now });
const c = concentracion(pareto, top);

console.log('');
console.log(tablaMarkdown(conEstado, top));
console.log('');
console.log(
  `concentración: el top ${top} explica ${Math.round(c.pct * 100)} % del potencial (${c.topN.toLocaleString('es-MX')} de ${c.total.toLocaleString('es-MX')} clics/mes)`,
);
console.log(`inventario del mercado: ${urlsInventario} entradas · con datos en GSC: ${pareto.length}`);
const libres = conEstado.filter((f) => f.estado === 'libre').length;
const frios = conEstado.filter((f) => f.estado === 'en-frio').length;
const auditar = conEstado.filter((f) => f.estado === 'auditar').length;
console.log(`estado: ${libres} libre(s) · ${frios} en frío · ${auditar} para auditar`);
if (huecos.length > 0) {
  console.log('');
  console.log('HUECOS DE CONTENIDO (demanda sin pieza: ni en el top 15)');
  for (const h of huecos) {
    console.log(`  · «${h.consulta}» — ${h.impresiones.toLocaleString('es-MX')} impresiones · mejor posición nuestra: ${h.mejorPosicion}`);
  }
}

// Informe en disco: markdown + CSV con todo, no solo el top.
const dir = join(ROOT, 'data', 'reportes');
mkdirSync(dir, { recursive: true });
const fecha = now.toISOString().slice(0, 10);
const md = [
  `# Pareto de oportunidad — ${marketId.toUpperCase()}`,
  '',
  `Ventana: ${window.start} → ${window.end} (${dias} días) · mínimo ${minimo} impresiones · enfriamiento ${cooldown} días`,
  `Generado: ${now.toISOString()}`,
  '',
  `**Concentración:** el top ${top} explica ${Math.round(c.pct * 100)} % del potencial (${c.topN.toLocaleString('es-MX')} de ${c.total.toLocaleString('es-MX')} clics/mes).`,
  '',
  tablaMarkdown(conEstado, top),
  '',
  `Libres: ${libres} · en frío: ${frios} · para auditar: ${auditar}`,
  '',
  ...(huecos.length > 0
    ? [
        '## Huecos de contenido',
        '',
        'Consultas con demanda en las que el blog no aparece ni en el top 15: candidatas a artículo nuevo.',
        '',
        '| Consulta | Impresiones | Mejor posición nuestra |',
        '|---|---|---|',
        ...huecos.map((h) => `| ${h.consulta} | ${h.impresiones.toLocaleString('es-MX')} | ${h.mejorPosicion} |`),
      ]
    : ['Sin huecos: todas las consultas con demanda tienen una pieza nuestra en el top 15.']),
  '',
].join('\n');
const csv = [
  'url,consulta_top,impresiones,clics,ctr,posicion,consultas,potencial_mes,estado,espera_dias,libre_el',
  ...conEstado.map((f) =>
    [f.url, `"${f.consultaTop.replace(/"/g, "'")}"`, f.impresiones, f.clics, f.ctr.toFixed(4), f.posicion, f.consultas, f.potencial, f.estado, f.esperaDias ?? '', f.libreEl ?? ''].join(','),
  ),
].join('\n');

const rutaMd = join(dir, `pareto-${marketId}-${fecha}.md`);
const rutaCsv = join(dir, `pareto-${marketId}-${fecha}.csv`);
writeFileSync(rutaMd, md, 'utf8');
writeFileSync(rutaCsv, csv, 'utf8');
console.log(`\ninforme: ${rutaMd}`);
console.log(`csv: ${rutaCsv}`);
