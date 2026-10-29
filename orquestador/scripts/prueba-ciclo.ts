#!/usr/bin/env node
/**
 * PRUEBA DEL CICLO — sin escrituras públicas.
 *
 * Demuestra cuatro cosas, en una sola corrida real:
 *  1. Guarda el estado de cada tarea y su resultado.
 *  2. Al repetirla no duplica trabajos y reanuda lo pendiente.
 *  3. Antes de proponer una entrada nueva comprueba si otra ya responde.
 *  4. Una falla queda registrada como fallida, nunca como completada.
 *
 * No escribe en WordPress, no toca metadatos y no publica. No imprime secretos.
 *
 * Uso:
 *   node scripts/prueba-ciclo.ts --market=mx [--n=3] [--limpiar]
 */

import { join } from 'node:path';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor, fetchInventory } from '../src/connectors/wordpress.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { readCredentials, searchVolume, serpOrganic } from '../src/connectors/dataforseo.ts';
import {
  loadState,
  saveState,
  createJob,
  touch,
  isTerminal,
  summary,
  type Job,
  type State,
} from '../src/jobs/store.ts';
import { checkCoverage, decideFromCoverage, type InventoryItem } from '../src/jobs/coverage.ts';
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, def?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : def;
};
const flag = (k: string): boolean => args.includes(`--${k}`);

const marketId = get('market', 'mx')!;
const n = Number(get('n', '3'));
const STATE_PATH = join(ROOT, 'data', 'estado', 'trabajos.json');
const REPORT_PATH = join(ROOT, 'data', 'estado', 'prueba-ciclo.md');

if (flag('limpiar') && existsSync(STATE_PATH)) {
  rmSync(STATE_PATH);
  console.log('estado anterior borrado (--limpiar)');
}

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);

console.log(`PRUEBA DEL CICLO · mercado ${market.countryCode} · ${new Date().toISOString()}`);
console.log('═'.repeat(78));

// ─────────────────────────────────────────────────────────────────────────────
// PASO 1 · Datos reales: inventario de WordPress y consultas de GSC
// ─────────────────────────────────────────────────────────────────────────────
const wpCfg = wpConfigFor(market);
if (!wpCfg) {
  console.error('Sin credenciales de WordPress para este mercado: no se puede probar.');
  process.exit(1);
}

const inv = await fetchInventory(wpCfg, { types: market.wpPostTypes, perPage: 100, maxPages: 10 });
const inventario: InventoryItem[] = inv.articles.map((a) => ({
  url: a.url,
  slug: a.slug,
  title: a.slug.replace(/-/g, ' '),
  ...(a.type ? { type: a.type } : {}),
}));
console.log(`inventario: ${inv.total} entradas (${inv.authMode})`);

const now = new Date();
const cutoff = reportingCutoff(now, 3);
const window = windowEndingAt(cutoff, 28);

/** Código ISO-3 que usa GSC, para no mezclar consultas de otros países. */
const ISO3: Record<string, string> = { MX: 'MEX', CO: 'COL', PA: 'PAN', CR: 'CRI', DO: 'DOM', VE: 'VEN', ES: 'ESP' };
const paisGsc = ISO3[market.countryCode] ?? market.countryCode;

const { token } = await getGscAccessToken(now);
const gsc = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window,
  dimensions: ['query', 'country'],
  rowLimit: 5000,
  maxRows: 5000,
});

const totalConsultas = gsc.rows?.length ?? 0;
const delPais = (gsc.rows ?? []).filter((r) => !r.country || r.country === paisGsc);

type ConsultaGsc = { query: string; impressions: number; clicks: number; ctr: number };

const consultas: ConsultaGsc[] = delPais
  .filter((r): r is typeof r & { query: string } => typeof r.query === 'string' && r.query !== '')
  .map((r) => ({
    query: r.query,
    impressions: r.impressions,
    clicks: r.clicks,
    ctr: r.ctr ?? 0,
  }))
  .filter((r) => r.impressions >= 200 && !/alegra/i.test(r.query))
  .sort((a, b) => b.impressions - a.impressions)
  .slice(0, n);

console.log(`GSC: ${totalConsultas} filas consulta×país · ${delPais.length} de ${paisGsc} · se evalúan ${consultas.length}`);
console.log('límites: solo consultas con impresiones en 28 días y del país del mercado');

// ─────────────────────────────────────────────────────────────────────────────
// PASO 2 · Trabajos y estado
// ─────────────────────────────────────────────────────────────────────────────
const state: State = loadState(STATE_PATH);
const antes = summary(state);
const creds = readCredentials();

const nuevos: Job[] = [];
const reanudados: Job[] = [];
const omitidos: Job[] = [];

/** Crea o recupera el trabajo. Devuelve también si hay que ejecutarlo. */
function preparar(kind: 'intervencion' | 'nuevo' | 'investigar', target: string): { job: Job; ejecutar: boolean } {
  const candidato = createJob(marketId, kind, target, now);
  const existente = state.jobs[candidato.id];

  if (!existente) {
    nuevos.push(candidato);
    return { job: candidato, ejecutar: true };
  }
  if (isTerminal(existente.status)) {
    omitidos.push(existente);
    return { job: existente, ejecutar: false };
  }
  reanudados.push(existente);
  return { job: existente, ejecutar: true };
}

const resultados: Array<{
  job: Job;
  cobertura?: string;
  decision?: string;
  motivo?: string;
  volumen?: number | null;
  serpRank?: number | null;
}> = [];

for (const c of consultas) {
  const { job: base, ejecutar } = preparar('nuevo', c.query);
  if (!ejecutar) {
    console.log(`\n· «${c.query}» → omitido (ya ${base.status})`);
    continue;
  }

  let job = touch(base, 'cobertura', { status: 'en_curso', attempts: base.attempts + 1 }, now);
  state.jobs[job.id] = job;

  // SERP en vivo (una consulta, profundidad 10).
  const serp = await serpOrganic(c.query, {
    locationName: market.dfsLocation,
    languageCode: market.languageCode,
    depth: 10,
    creds,
  });

  // Volumen de demanda.
  const vol = await searchVolume([c.query], {
    locationName: market.dfsLocation,
    languageCode: market.languageCode,
    creds,
  });
  const volumen = vol.rows[0]?.searchVolume ?? null;

  const cov = checkCoverage({
    query: c.query,
    marketHost: market.host,
    marketPath: market.basePath,
    inventory: inventario,
    serpItems: serp.items.map((i) => ({ url: i.url, rank: i.position })),
  });

  const decision = decideFromCoverage(cov, { volume: volumen, minVolume: 500 });

  job = touch(job, 'decidido', {
    status: 'hecho',
    decision: decision.decision,
    reason: decision.reason,
    evidence: {
      impresionesGsc: c.impressions,
      clicsGsc: c.clicks,
      ctrGsc: Number((c.ctr ?? 0).toFixed(4)),
      volumen,
      serpAlegra: cov.best?.serpRank ?? null,
      veredictoCobertura: cov.verdict,
      candidatos: cov.candidates.slice(0, 3),
      limites: cov.limits,
    },
    sources: [
      { url: `GSC ${market.gscProperty}`, what: 'consultas con impresiones', consultedAt: now.toISOString() },
      { url: `SERP «${c.query}» (${market.dfsLocation})`, what: `top ${serp.items.length}`, consultedAt: now.toISOString() },
      { url: `Inventario WordPress ${wpCfg.baseUrl}`, what: `${inv.total} entradas`, consultedAt: now.toISOString() },
    ],
    result: { decision: decision.decision },
  }, now);
  state.jobs[job.id] = job;

  resultados.push({
    job,
    cobertura: cov.verdict,
    decision: decision.decision,
    motivo: decision.reason,
    volumen,
    serpRank: cov.best?.serpRank ?? null,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PASO 3 · Un caso que NO se puede completar (real, no simulado)
// ─────────────────────────────────────────────────────────────────────────────
{
  const consultaLarga =
    'como sacar la constancia de situacion fiscal en el portal del sat sin contrasena ni firma electronica avanzada';
  const { job: base, ejecutar } = preparar('nuevo', consultaLarga);
  if (ejecutar) {
    let job = touch(base, 'volumen', { status: 'en_curso', attempts: base.attempts + 1 }, now);
    state.jobs[job.id] = job;

    const vol = await searchVolume([consultaLarga], {
      locationName: market.dfsLocation,
      languageCode: market.languageCode,
      creds,
    });
    const fila = vol.rows[0];

    job = touch(job, 'volumen', {
      // Sin volumen no se puede priorizar: el trabajo queda abierto, no hecho.
      status: fila?.searchVolume != null ? 'hecho' : 'necesita_datos',
      ...(fila?.searchVolume != null ? { decision: 'INVESTIGAR' } : {}),
      reason:
        fila?.searchVolume != null
          ? 'volumen obtenido; queda pendiente la comprobación de cobertura'
          : `DataForSEO no devolvió volumen (${vol.skipped.length} consulta(s) descartadas: máximo 10 palabras por keyword). Sin demanda verificada no se decide.`,
      evidence: { descartadas: vol.skipped, palabras: consultaLarga.split(/\s+/).length },
    }, now);
    state.jobs[job.id] = job;

    resultados.push({ job, cobertura: '—', decision: job.decision ?? 'NECESITA_DATOS', motivo: job.reason });
  } else {
    omitidos.push(base);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PASO 4 · Un fallo de verdad: se registra y NO cuenta como terminado
// ─────────────────────────────────────────────────────────────────────────────
{
  const objetivo = 'fallo-controlado::servicio-no-disponible';
  const { job: base, ejecutar } = preparar('investigar', objetivo);
  if (ejecutar) {
    let job = touch(base, 'llamada-externa', { status: 'en_curso', attempts: base.attempts + 1 }, now);
    try {
      // Fallo inyectado a propósito para probar la ruta de error. No es un dato
      // simulado: es una llamada que se fuerza a fallar para ver el registro.
      throw new Error('HTTP 503 del proveedor SERP (fallo inyectado para la prueba)');
    } catch (err) {
      job = touch(job, 'llamada-externa', {
        status: 'fallido',
        error: (err as Error).message,
        reason: 'la tarea no se completó; requiere reintento',
      }, now);
      state.jobs[job.id] = job;
      resultados.push({ job, cobertura: '—', decision: '—', motivo: job.error });
    }
  } else {
    omitidos.push(base);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PASO 5 · Guardar estado e informe
// ─────────────────────────────────────────────────────────────────────────────
saveState(STATE_PATH, state);
const despues = summary(state);

const md: string[] = [];
md.push(`# Prueba del ciclo — ${market.countryCode} · ${now.toISOString()}`);
md.push('');
md.push('Sin escrituras en WordPress. Sin cambios de metadatos. Sin publicación.');
md.push('');
md.push('## Estado guardado');
md.push('');
md.push('| Estado | Antes | Después |');
md.push('| --- | --- | --- |');
for (const k of Object.keys(despues) as Array<keyof typeof despues>) {
  md.push(`| ${k} | ${antes[k]} | ${despues[k]} |`);
}
md.push('');
md.push('## Decisiones de esta corrida');
md.push('');
md.push('| Consulta / objetivo | Cobertura | Decisión | Motivo |');
md.push('| --- | --- | --- | --- |');
for (const r of resultados) {
  md.push(`| ${r.job.target.slice(0, 60)} | ${r.cobertura ?? '—'} | ${r.decision ?? '—'} | ${(r.motivo ?? '').replace(/\|/g, '/')} |`);
}
md.push('');
md.push('## Límites de los datos de esta prueba');
md.push('');
md.push('- GSC: solo consultas con impresiones en los últimos 28 días (las de mayor cola larga no aparecen).');
md.push('- SERP: profundidad 10 para una sola ubicación; no se miran resultados 11-100.');
md.push('- Volumen: Google Ads vía DataForSEO; no es dificultad de posicionamiento.');
md.push('- Cobertura: se compara con título y slug, no con el cuerpo del artículo.');
md.push('- No se usa comparación interanual: aún no está implementada.');

mkdirSync(join(ROOT, 'data', 'estado'), { recursive: true });
writeFileSync(REPORT_PATH, md.join('\n'), 'utf8');

console.log('');
console.log('─'.repeat(78));
console.log(`nuevos: ${nuevos.length} · reanudados: ${reanudados.length} · omitidos: ${omitidos.length}`);
console.log(`estado: ${Object.entries(despues).map(([k, v]) => `${k}=${v}`).join('  ')}`);
console.log('');
for (const r of resultados) {
  console.log(`· ${r.job.target.slice(0, 55)}`);
  console.log(`   estado: ${r.job.status}  decisión: ${r.decision ?? '—'}  cobertura: ${r.cobertura ?? '—'}`);
  if (r.motivo) console.log(`   motivo: ${r.motivo.slice(0, 150)}`);
  if (r.job.error) console.log(`   error: ${r.job.error}`);
}
console.log('');
console.log(`estado guardado en: ${STATE_PATH}`);
console.log(`informe:            ${REPORT_PATH}`);
