import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPriority,
  findSharedQueries,
  priorityScore,
  urgencyOf,
  renderConsolidated,
  type OrchestratorResult,
} from '../src/orchestrator.ts';
import { loadMarkets } from '../src/markets.ts';
import { resolve } from 'node:path';
import type { Market } from '../src/core/types.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';
import type { MarketRun } from '../src/run-market.ts';

const alert = (over: Partial<ScoredAlert> = {}): ScoredAlert => ({
  kind: 'CTR_COLLAPSE',
  marketId: 'mx',
  url: 'https://blog.alegra.com/mexico/x/',
  current: { clicks: 100, impressions: 50000, ctr: 0.002, position: 7 },
  previous: null,
  severity: 'ROJO',
  detector: 'test',
  signals: {},
  evidence: [],
  score: {
    band: 'ALTA',
    score: 80,
    scoreRaw: 80,
    maxPossible: 100,
    coverage: 1,
    criteria: {},
    missingCriteria: [],
    penalties: [],
    confidence: 0.8,
  },
  action: 'INTERVENIR',
  ...over,
});

const run = (marketId: string, countryCode: string, alerts: ScoredAlert[]): MarketRun => ({
  market: { id: marketId, countryCode } as Market,
  result: {
    market: { id: marketId, countryCode } as Market,
    window: { current: { start: 'a', end: 'b' }, previous: { start: 'c', end: 'd' } },
    totals: { clicks: 0, impressions: 0, ctr: 0, clicksDelta: null, impressionsDelta: null, pages: 0, pagesPrevious: 0 },
    semaforo: 'ROJO',
    alerts,
    excluded: [],
    excludedTotal: 0,
    mergedVariants: 0,
    countsByKind: {},
    gaps: [],
  },
  mdPath: '',
  jsonPath: '',
  costUsd: 0.1,
});

test('la urgencia escala con el semáforo', () => {
  assert.equal(urgencyOf('ROJO'), 3);
  assert.equal(urgencyOf('AMARILLO'), 2);
  assert.equal(urgencyOf('VERDE'), 1);
});

test('prioridad = impacto × urgencia ÷ esfuerzo', () => {
  const rojo = alert({ severity: 'ROJO' });
  const amarillo = alert({ severity: 'AMARILLO' });
  assert.ok(priorityScore(rojo) > priorityScore(amarillo));

  // Un CTR roto cuesta menos esfuerzo (esfuerzo 1) que una caída de posición (2).
  const ctr = priorityScore(alert({ kind: 'CTR_COLLAPSE' }));
  const pos = priorityScore(alert({ kind: 'POSITION_DROP' }));
  assert.ok(ctr > pos, 'con la misma puntuación, lo barato va primero');
});

test('el backlog multipaís se corta en 12 y no mezcla países en un mismo ítem', () => {
  const alerts = Array.from({ length: 20 }, (_, i) =>
    alert({ url: `https://blog.alegra.com/mexico/x${i}/`, score: { ...alert().score, score: 50 + i } }),
  );
  const items = buildPriority([run('mx', 'MX', alerts), run('pa', 'PA', [alert({ marketId: 'pa' })])]);
  assert.equal(items.length, 12);
  assert.ok(items.every((i) => ['MX', 'PA'].includes(i.countryCode)));
});

test('una página con varias señales ocupa un solo lugar en el backlog', () => {
  const mismaPagina = [
    alert({ kind: 'CTR_COLLAPSE' }),
    alert({ kind: 'QUICK_WIN' }),
    alert({ kind: 'IMPRESSION_LOSS' }),
  ];
  const items = buildPriority([run('mx', 'MX', mismaPagina)]);
  assert.equal(items.length, 1, 'tres señales sobre la misma URL = una acción');
});

test('la misma página en dos países SÍ son dos ítems', () => {
  const url = 'https://blog.alegra.com/mexico/x/';
  const items = buildPriority([
    run('mx', 'MX', [alert({ url })]),
    run('pa', 'PA', [alert({ url: 'https://blog.alegra.com/panama/x/' })]),
  ]);
  assert.equal(items.length, 2);
});

test('detecta consultas repetidas entre mercados sin fusionar datos', () => {
  const a = alert({ marketId: 'mx', demand: { volume: 1000, primaryQuery: 'unidad tributaria', source: 'DATAFORSEO' } });
  const b = alert({ marketId: 've', demand: { volume: 400, primaryQuery: 'unidad tributaria', source: 'DATAFORSEO' } });
  const c = alert({ marketId: 'pa', demand: { volume: 10, primaryQuery: 'otra cosa', source: 'DATAFORSEO' } });
  const shared = findSharedQueries([run('mx', 'MX', [a]), run('ve', 'VE', [b]), run('pa', 'PA', [c])]);
  assert.equal(shared.length, 1);
  assert.deepEqual(shared[0]!.markets, ['mx', 've']);
  assert.equal(shared[0]!.query, 'unidad tributaria');
});

test('España queda inactiva y no entra en la corrida', () => {
  const { markets, inactive, errors } = loadMarkets(resolve(import.meta.dirname, '..', 'config', 'markets'));
  assert.deepEqual(errors, []);
  // Decisión de producto: el orquestador trabaja solo México, Panamá y Venezuela.
  // CO, CR y DO quedan en pausa cargadas como inactivas; no se borran.
  assert.deepEqual(markets.map((m) => m.id).sort(), ['mx', 'pa', 've']);
  assert.equal(markets.length, 3);
  assert.deepEqual(inactive.map((m) => m.id).sort(), ['co', 'cr', 'do', 'es']);
  const espana = inactive.find((m) => m.id === 'es');
  assert.ok(espana, 'España debe seguir en la lista de inactivos');
  assert.ok(espana!.notes && espana!.notes.length > 0, 'el motivo debe quedar declarado');
});

test('el reporte consolidado declara mercados fuera y limitaciones', () => {
  const o: OrchestratorResult = {
    runs: [run('mx', 'MX', [alert()])],
    failures: [],
    skipped: [{ id: 'es', countryCode: 'ES' } as Market],
    totalCostUsd: 0.1,
    semaforo: 'ROJO',
    alertsTotal: 1,
    priority: buildPriority([run('mx', 'MX', [alert()])]),
    sharedQueries: [],
  };
  const md = renderConsolidated(o, { current: '2026-10-25', previous: '2026-09-27' }, new Date('2026-10-28T12:00:00Z'));
  assert.match(md, /Semáforo global: ROJO/);
  assert.match(md, /Fuera de este orquestador/);
  assert.match(md, /\*\*Fuera de este orquestador:\*\* ES/);
  assert.match(md, /GA4 sin conectar/);
  assert.match(md, /Ninguna cifra proviene de un modelo/);
});
