import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCredentials, partitionKeywords, MAX_WORDS_PER_KEYWORD } from '../src/connectors/dataforseo.ts';
import { deriveCriteria, DEMAND_CEILING, scoreOpportunity } from '../src/core/scoring.ts';
import { enrichAlerts, runAlertas } from '../src/pipeline/alertas.ts';
import type { Alert, Market } from '../src/core/types.ts';
import { readFileSync } from 'node:fs';

const market = JSON.parse(
  readFileSync(new URL('../config/markets/mx.json', import.meta.url), 'utf8'),
) as Market;

const alert = (over: Partial<Alert> = {}): Alert => ({
  kind: 'CTR_COLLAPSE',
  marketId: 'mx',
  url: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/',
  current: { clicks: 1652, impressions: 250271, ctr: 0.0066, position: 9.3 },
  previous: null,
  severity: 'ROJO',
  detector: 'test',
  signals: { impressions: 250271, ctrRatio: 0.13, lostClicksEstimate: 10867, position: 9.3 },
  evidence: ['x'],
  ...over,
});

test('una consulta larga no puede envenenar el lote completo', () => {
  // Regresión: DataForSEO devuelve 40501 y descarta TODO el lote si una sola
  // keyword supera 10 palabras. Pasó en Colombia y Costa Rica: se perdió el
  // volumen de 49 consultas por una pregunta larga de GSC.
  const { usable, skipped } = partitionKeywords([
    'nomina electronica fechas 2026',
    'el certificado tributario es el mismo de retencion en la fuente',
    'liquidador de nomina',
    '  nomina   electronica   fechas   2026  ',
  ]);
  assert.equal(usable.length, 2, 'deduplica y normaliza espacios');
  assert.equal(skipped.length, 1);
  assert.match(skipped[0]!, /certificado tributario/);
  assert.ok(skipped[0]!.split(' ').length > MAX_WORDS_PER_KEYWORD);
});

test('el filtro no toca consultas válidas de 10 palabras', () => {
  const diez = 'a b c d e f g h i j';
  const { usable, skipped } = partitionKeywords([diez]);
  assert.equal(usable.length, 1);
  assert.equal(skipped.length, 0);
});

test('los huecos declarados después de detectar llegan al reporte', () => {
  // Regresión: runAlertas copiaba el arreglo y los huecos de DataForSEO
  // desaparecían; el reporte decía «sin huecos» con un lote fallido.
  const gaps: Parameters<typeof runAlertas>[0]['gaps'] = [];
  const result = runAlertas({
    market,
    current: [{ page: alert().url, clicks: 100, impressions: 60000, ctr: 0.0017, position: 8 }],
    previous: [],
    currentWindow: { start: '2026-09-28', end: '2026-10-25' },
    previousWindow: { start: '2026-08-31', end: '2026-09-27' },
    gaps,
  });
  gaps.push({
    source: 'DATAFORSEO',
    scope: 'dfs.mx.search_volume',
    reason: 'API_ERROR',
    detail: 'simulado',
    blocks: ['volumen'],
  });
  assert.equal(result.gaps.length, 1, 'el hueco posterior debe verse en el resultado');
});

test('sin credenciales falla con un mensaje claro, no con NaN', () => {
  assert.throws(() => readCredentials({}), /DATAFORSEO_LOGIN/);
});

test('las credenciales se leen del entorno', () => {
  const c = readCredentials({ DATAFORSEO_LOGIN: 'a@b.com', DATAFORSEO_PASSWORD: 'secreto' });
  assert.equal(c.login, 'a@b.com');
  assert.equal(c.password, 'secreto');
});

test('con volumen real la demanda sale del volumen, no de las impresiones', () => {
  const conVolumen = deriveCriteria(alert(), market, {
    volume: 1_000_000,
    primaryQuery: 'constancia de situacion fiscal',
    source: 'DATAFORSEO',
  });
  assert.equal(conVolumen.demanda, 1, 'un millón de búsquedas satura el techo de normalización');
  assert.ok(DEMAND_CEILING > 0);
});

test('las impresiones pueden SOBREESTIMAR la demanda, y el volumen lo corrige', () => {
  // Caso real: 65.781 impresiones con una consulta de sólo 260 búsquedas/mes
  // («como cambiar mi regimen fiscal»). El proxy de GSC la ponía arriba; el
  // volumen real la baja.
  const proxy = deriveCriteria(alert(), market);
  const real = deriveCriteria(alert(), market, {
    volume: 260,
    primaryQuery: 'como cambiar de regimen fiscal',
    source: 'DATAFORSEO',
  });
  assert.ok(proxy.demanda! > real.demanda!, `proxy ${proxy.demanda} vs real ${real.demanda}`);
  assert.ok(real.demanda! < 0.5, `demanda con volumen real: ${real.demanda}`);
});

test('un mercado pequeño no se infla por tener muchas impresiones', () => {
  // Mismo tráfico, volumen real bajo: la demanda debe caer.
  const criteria = deriveCriteria(alert(), market, {
    volume: 260,
    primaryQuery: 'como cambiar de regimen fiscal',
    source: 'DATAFORSEO',
  });
  assert.ok(criteria.demanda! < 0.5, `demanda calculada: ${criteria.demanda}`);
});

test('si el volumen viene en cero se declara proxy en lugar de asumir demanda', () => {
  const criteria = deriveCriteria(alert(), market, {
    volume: 0,
    primaryQuery: 'consulta rara',
    source: 'DATAFORSEO',
  });
  // El conector marca GSC_PROXY cuando no hay volumen utilizable; aquí se
  // verifica que un 0 no se convierta en demanda alta.
  assert.ok(criteria.demanda !== undefined);
  const proxy = deriveCriteria(alert(), market);
  assert.equal(criteria.demanda, proxy.demanda);
});

test('enriquecer repuntúa y conserva la acción como intervención', () => {
  const base = runAlertas({
    market,
    current: [
      { page: alert().url, clicks: 1652, impressions: 250271, ctr: 0.0066, position: 9.3 },
    ],
    previous: [],
    currentWindow: { start: '2026-09-28', end: '2026-10-25' },
    previousWindow: { start: '2026-08-31', end: '2026-09-27' },
  });
  assert.ok(base.alerts.length >= 1);

  const enriched = enrichAlerts(base.alerts, market, new Map([
    [alert().url, { volume: 1_000_000, primaryQuery: 'constancia de situacion fiscal', source: 'DATAFORSEO' as const }],
  ]));

  const primero = enriched[0]!;
  assert.equal(primero.demand?.volume, 1_000_000);
  assert.equal(primero.action, 'INTERVENIR');
  assert.ok(primero.score.score >= base.alerts[0]!.score.score, 'más demanda no puede bajar la puntuación');
});

test('el criterio de demanda influye en la puntuación final', () => {
  const alto = scoreOpportunity(deriveCriteria(alert(), market, { volume: 1_000_000, primaryQuery: 'x', source: 'DATAFORSEO' }));
  const bajo = scoreOpportunity(deriveCriteria(alert(), market, { volume: 100, primaryQuery: 'x', source: 'DATAFORSEO' }));
  assert.ok(alto.score > bajo.score);
});

test('AEO: sin presencia en el top 10 y con PAA, el potencial es máximo', () => {
  const criteria = deriveCriteria(alert(), market, undefined, {
    query: 'constancia de situacion fiscal',
    alegraRank: null,
    paaCount: 4,
    paaQuestions: ['¿Cómo saco mi constancia?', '¿Es gratis?'],
    topDomains: ['sat.gob.mx', 'gob.mx'],
    costUsd: 0.002,
  });
  assert.equal(criteria.aeo, 1);
});

test('AEO: si ya estamos en el top 3, el potencial es bajo', () => {
  const criteria = deriveCriteria(alert(), market, undefined, {
    query: 'x',
    alegraRank: 2,
    paaCount: 0,
    paaQuestions: [],
    topDomains: ['alegra.com'],
    costUsd: 0.002,
  });
  assert.equal(criteria.aeo, 0.2);
});

test('sin SERP el criterio AEO queda declarado como no calculado', () => {
  const criteria = deriveCriteria(alert(), market);
  assert.equal(criteria.aeo, undefined);
  assert.equal(scoreOpportunity(criteria).missingCriteria.includes('aeo'), true);
});

test('con SERP y volumen la cobertura sube y AEO deja de faltar', () => {
  const sinNada = scoreOpportunity(deriveCriteria(alert(), market));
  const completo = scoreOpportunity(
    deriveCriteria(
      alert(),
      market,
      { volume: 1_000_000, primaryQuery: 'x', source: 'DATAFORSEO' },
      { query: 'x', alegraRank: null, paaCount: 3, paaQuestions: ['a'], topDomains: [], costUsd: 0.002 },
    ),
  );
  assert.ok(completo.coverage > sinNada.coverage);
  assert.equal(completo.missingCriteria.includes('aeo'), false);
});
