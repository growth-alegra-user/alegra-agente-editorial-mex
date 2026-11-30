#!/usr/bin/env node
/**
 * DIAGNÓSTICO DE SELECCIÓN — solo lectura.
 *
 * Responde «¿por qué el agente no trabajó hoy X?» con los mismos datos y las
 * mismas funciones que usa el ciclo real: Search Console (90 días), inventario
 * de WordPress y el estado de intervenciones.
 *
 * No escribe en WordPress, no llama al modelo y no pide nada a Ahrefs.
 *
 * Uso:
 *   node scripts/diagnostico-seleccion.ts [--market=mx] [--top=12]
 */

import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { fetchInventory, wpConfigFor } from '../src/connectors/wordpress.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import type { GscRow } from '../src/core/types.ts';
import { construirPareto, marcarEstados } from '../src/jobs/pareto.ts';
import { colaDeIntervencion } from '../src/jobs/colas.ts';
import { construirPerfiles, marcarCanibalizacion } from '../src/jobs/atribucion.ts';
import {
  CONFIG_POR_DEFECTO,
  ctrDePagina,
  construirHipotesis,
  elegirTrabajoDelDia,
  evaluarUrl,
  mejorIntervencionDelMercado,
  resolverCanibalizacion,
  type PerfilUrl,
} from '../src/jobs/seleccion.ts';
import { evidenciaDesdeFilas } from '../src/editorial/evidencia.ts';
import { decidirEstrategia, ENFRIAMIENTO_DIAS, MINIMO_MADURACION_DIAS } from '../src/editorial/estrategia.ts';
import { loadState, isCompleted } from '../src/jobs/store.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, d?: string): string => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : (d as string);
};

const marketId = get('market', 'mx');
const TOP = Number(get('top', '12'));
const now = new Date();

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const basePath = market.basePath || '/';
const ventana90 = windowEndingAt(reportingCutoff(now, 3), 90);

const state = loadState(join(ROOT, 'data', 'estado', 'ciclo.json'));

// Mismo mapa de enfriamiento que el ciclo: la clave es la URL intervenida.
const ultimaIntervencion = new Map<string, string>();
for (const j of Object.values(state.jobs)) {
  if (j.kind !== 'intervencion' || j.status !== 'hecho') continue;
  const r = j.result as { publicacion?: { link?: string }; url?: string } | undefined;
  const clave = r?.url ?? r?.publicacion?.link ?? `q:${j.target.toLowerCase()}`;
  const previo = ultimaIntervencion.get(clave);
  if (!previo || j.updatedAt > previo) ultimaIntervencion.set(clave, j.updatedAt);
}

const { token } = await getGscAccessToken(now);
const pagina90 = await querySearchAnalytics({
  accessToken: token, siteUrl: market.gscProperty, window: ventana90,
  dimensions: ['page', 'query'], pageContains: basePath, rowLimit: 25_000, maxRows: 25_000,
});

const inventario = await (async () => {
  const wp = wpConfigFor(market);
  if (!wp) return [];
  try {
    const inv = await fetchInventory(wp, { types: market.wpPostTypes });
    return inv.articles;
  } catch {
    return [];
  }
})();

const pareto = marcarEstados(
  construirPareto(pagina90.rows as never, { minimoImpresiones: 500, dias: 90, host: market.host }),
  ultimaIntervencion,
  { cooldownDias: ENFRIAMIENTO_DIAS, hoy: now },
);

const fechaPorUrl = new Map<string, string>();
for (const i of inventario) {
  const fechas = [i.date, i.modified].filter((f): f is string => Boolean(f)).sort();
  fechaPorUrl.set(i.url.replace(/\/+$/, '').toLowerCase(), fechas.at(-1) ?? '');
}
const diasDeLaUrl = (url: string): number | null => {
  const fecha = fechaPorUrl.get(url.replace(/\/+$/, '').toLowerCase());
  if (!fecha) return null;
  const d = Math.floor((now.getTime() - new Date(fecha).getTime()) / 86_400_000);
  return Number.isFinite(d) ? d : null;
};

const enFrio = new Set(
  [...ultimaIntervencion.entries()]
    .filter(([, fecha]) => (now.getTime() - new Date(fecha).getTime()) / 86_400_000 < ENFRIAMIENTO_DIAS)
    .map(([u]) => u.replace(/\/+$/, '').toLowerCase()),
);
const enCola = new Set(colaDeIntervencion(pareto, { enEnfriamiento: new Set(), max: 100 }).map((c) => c.url));

console.log(`\n${marketId.toUpperCase()} · ventana ${ventana90.start} → ${ventana90.end} · ${pagina90.rows.length} filas page+query`);
console.log(`URLs con 500+ impresiones: ${pareto.length} · intervenciones registradas: ${ultimaIntervencion.size}`);
console.log(`claves de enfriamiento: ${[...ultimaIntervencion.keys()].join(' · ') || 'ninguna'}`);
console.log('');
console.log('| # | URL | pot/mes | CTR | pos | estado | madura | etapa1 | en frío | en cola A |');
console.log('|---|---|---|---|---|---|---|---|---|---|');

for (const [i, f] of pareto.slice(0, TOP).entries()) {
  const dias = diasDeLaUrl(f.url);
  const madura = dias === null ? 'sin fecha' : dias >= MINIMO_MADURACION_DIAS ? `${dias} d` : `${dias} d (NO)`;
  const ev = evidenciaDesdeFilas({
    market: marketId,
    url: f.url,
    filasActuales: pagina90.rows as unknown as Array<Record<string, unknown>>,
    filasPrevias: [],
    diasPublicada: dias,
  });
  const v = decidirEstrategia(ev);
  const enA = enCola.has(f.url) ? 'sí' : 'NO';
  const ya = enFrio.has(f.url.replace(/\/+$/, '').toLowerCase()) ? 'sí' : 'no';
  console.log(
    `| ${i + 1} | \`${f.url.replace(/^https?:\/\/[^/]+/, '')}\` | ${f.potencial} | ${(f.ctr * 100).toFixed(2)} % | ${f.posicion} | ${f.estado}${f.esperaDias ? ` (${f.esperaDias} d)` : ''} | ${madura} | ${v.decision}${v.alcance ? `/${v.alcance}` : ''} | ${ya} | ${enA} |`,
  );
  console.log(`|   | ↳ ${v.motivos[0] ?? ''} | | | | | | | | |`);
}

// Cómo lo ve el selector de páginas (el que manda en el turno INTERVENIR).
const perfiles: PerfilUrl[] = resolverCanibalizacion(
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

console.log('\nSELECTOR DE PÁGINAS sobre las 5 primeras del Pareto:');
for (const f of pareto.slice(0, 5)) {
  const perfil = perfiles.find((p) => p.url.replace(/\/+$/, '').toLowerCase() === f.url.replace(/\/+$/, '').toLowerCase());
  if (!perfil) {
    console.log(`  · ${f.url} → sin perfil (fuera del corte de 25.000 filas) `);
    continue;
  }
  const d = evaluarUrl(perfil, now, { ...CONFIG_POR_DEFECTO, cooldownDias: ENFRIAMIENTO_DIAS }, ultimaIntervencion);
  const pag = ctrDePagina(perfil);
  const h = construirHipotesis(perfil, { ...CONFIG_POR_DEFECTO, cooldownDias: ENFRIAMIENTO_DIAS });
  console.log(
    `  · ${f.url.replace(/^https?:\/\/[^/]+/, '')} → ${d.estado} · CTR página ${(pag.ctr * 100).toFixed(2)} % pos ${pag.posicion.toFixed(1)} · hipótesis ${h ? 'sí' : 'NO'} · ${d.motivo.slice(0, 110)}`,
  );
}

const delDia = elegirTrabajoDelDia(perfiles, now, { ...CONFIG_POR_DEFECTO, cooldownDias: ENFRIAMIENTO_DIAS }, ultimaIntervencion);
console.log(`\nTRABAJO DEL DÍA (selector, todas las páginas): ${delDia.estado} ${delDia.url ?? ''}`);
console.log(`  ${delDia.motivo}`);

// ── Simulación de la cadena de decisión del ciclo ──────────────────────────
// Misma secuencia que scripts/ciclo.ts: consulta ganadora (primera de la cola A,
// la que ya pasó la etapa 1) → selector sobre SU url → si no autoriza, la mejor
// intervención del resto de la cola A.
const cola = colaDeIntervencion(pareto, { enEnfriamiento: enFrio, max: 40 })
  .filter((c) => !c.url || (diasDeLaUrl(c.url) ?? 999) >= MINIMO_MADURACION_DIAS)
  .map((c) => ({
    c,
    v: decidirEstrategia(
      evidenciaDesdeFilas({
        market: marketId,
        url: c.url ?? '',
        filasActuales: pagina90.rows as unknown as Array<Record<string, unknown>>,
        filasPrevias: [],
        diasPublicada: c.url ? diasDeLaUrl(c.url) : null,
      }),
    ),
  }))
  .filter((x) => x.v.decision === 'INTERVENIR' && x.c.url)
  .sort((a, b) => b.v.metricas.potencial - a.v.metricas.potencial);

console.log(`\nCOLA A (etapa 1 aprobada, madura, sin enfriamiento): ${cola.length}`);
for (const x of cola.slice(0, 5)) {
  console.log(`  · ${x.c.url!.replace(/^https?:\/\/[^/]+/, '')} · ${x.v.metricas.potencial} clics/mes · «${x.c.query}»`);
}

const ganadora = cola[0];
if (ganadora) {
  const perfilGanador = perfiles.find((p) => p.url === ganadora.c.url);
  const dGanador = perfilGanador
    ? evaluarUrl(perfilGanador, now, { ...CONFIG_POR_DEFECTO, cooldownDias: ENFRIAMIENTO_DIAS }, ultimaIntervencion)
    : null;
  console.log(
    `\nSIMULACIÓN DEL CICLO: consulta ganadora «${ganadora.c.query}» → selector ${dGanador?.estado ?? 'sin perfil'}`,
  );
  if (!dGanador || dGanador.estado !== 'UPDATE_CANDIDATE') {
    const elegibles = new Set(cola.map((x) => x.c.url!));
    const alt = mejorIntervencionDelMercado(perfiles, now, { ...CONFIG_POR_DEFECTO, cooldownDias: ENFRIAMIENTO_DIAS }, ultimaIntervencion, elegibles);
    console.log(`  la ganadora no autoriza → alternativa del mercado: ${alt?.url ?? 'NINGUNA'}`);
    if (alt) console.log(`  ${alt.motivo}`);
  } else {
    console.log(`  la corrida trabajaría «${ganadora.c.query}» sobre ${ganadora.c.url} (no llega a la red de seguridad)`);
  }
}

const objetivo = get('url', '');
if (objetivo) {
  const perfil = perfiles.find((p) => p.url.includes(objetivo));
  console.log(`\nDETALLE de ${objetivo}:`);
  if (!perfil) {
    console.log('  no hay perfil (sin filas page+query para esa URL)');
  } else {
    const d = evaluarUrl(perfil, now, { ...CONFIG_POR_DEFECTO, cooldownDias: ENFRIAMIENTO_DIAS }, ultimaIntervencion);
    const pag = ctrDePagina(perfil);
    console.log(`  estado: ${d.estado}`);
    console.log(`  motivo: ${d.motivo}`);
    console.log(`  página: CTR ${(pag.ctr * 100).toFixed(2)} % · pos ${pag.posicion.toFixed(1)} · ${Math.round(pag.impresiones)} impresiones (90 d) · tipo ${perfil.tipo} · intención ${perfil.intencion}`);
    console.log(`  puntuación: ${d.puntuacion ? `${d.puntuacion.total}/100 ${JSON.stringify(d.puntuacion.desglose)} ${JSON.stringify(d.puntuacion.penalizaciones)}` : 'sin puntuación'}`);
    console.log(`  hipótesis: ${d.hipotesis ? d.hipotesis.problema : 'ninguna'}`);
    console.log(`  consultas (top 5 por impresiones): ${[...perfil.consultas].sort((a, b) => b.impressions - a.impressions).slice(0, 5).map((c) => `«${c.query}» ${c.impressions} imp pos ${c.position.toFixed(1)}`).join(' · ')}`);
  }
}

const hechos = Object.values(state.jobs).filter((j) => j.marketId === marketId && isCompleted(j.status));
console.log(`\nTrabajos completados en ${marketId.toUpperCase()}: ${hechos.map((j) => `${j.id} (${j.updatedAt.slice(0, 10)})`).join(', ') || 'ninguno'}`);
if (existsSync(join(ROOT, 'data', 'estado', 'corridas', `${marketId}.json`))) {
  const c = JSON.parse(await import('node:fs').then((m) => m.readFileSync(join(ROOT, 'data', 'estado', 'corridas', `${marketId}.json`), 'utf8')));
  console.log(`Última corrida: ${JSON.stringify(c)}`);
}
console.log('\n(solo lectura: no se escribió nada)');
