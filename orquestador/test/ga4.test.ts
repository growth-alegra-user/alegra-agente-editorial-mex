import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePagePath } from '../src/connectors/ga4.ts';
import { deriveCriteria, scoreOpportunity } from '../src/core/scoring.ts';
import type { Alert, Market } from '../src/core/types.ts';
import { readFileSync } from 'node:fs';

const market = JSON.parse(
  readFileSync(new URL('../config/markets/mx.json', import.meta.url), 'utf8'),
) as Market;

test('normaliza rutas de GA4 para cruzarlas con las URLs de GSC', () => {
  assert.equal(normalizePagePath('/mexico/constancia-de-situacion-fiscal/'), '/mexico/constancia-de-situacion-fiscal');
  assert.equal(normalizePagePath('/mexico/constancia-de-situacion-fiscal'), '/mexico/constancia-de-situacion-fiscal');
  assert.equal(normalizePagePath('/MEXICO/Constancia/'), '/mexico/constancia');
  assert.equal(normalizePagePath('/mexico/x?utm_source=newsletter'), '/mexico/x');
  assert.equal(normalizePagePath('mexico/sin-barra'), '/mexico/sin-barra');
  assert.equal(normalizePagePath('/'), '/');
});

test('la ruta de una URL de GSC coincide con la de GA4', () => {
  const fromGsc = normalizePagePath(new URL('https://blog.alegra.com/mexico/cuentas-contables/').pathname);
  const fromGa4 = normalizePagePath('/mexico/cuentas-contables');
  assert.equal(fromGsc, fromGa4, 'sin esto el cruce silenciosamente devuelve cero');
});

const alert = (): Alert => ({
  kind: 'CTR_COLLAPSE',
  marketId: 'mx',
  url: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/',
  current: { clicks: 1652, impressions: 250271, ctr: 0.0066, position: 9.3 },
  previous: null,
  severity: 'ROJO',
  detector: 'test',
  signals: { impressions: 250271, ctrRatio: 0.13, lostClicksEstimate: 10867, position: 9.3 },
  evidence: [],
});

test('con GA4 el impacto se mide en sesiones con interacción, no en clics', () => {
  const sinGa4 = deriveCriteria(alert(), market);
  const conGa4 = deriveCriteria(alert(), market, undefined, undefined, {
    sessions: 2220,
    engagedSessions: 1240,
    engagementRate: 0.56,
    source: 'GA4',
  });

  assert.ok(sinGa4.impacto! > 0.9, `sin GA4 el impacto usa clics: ${sinGa4.impacto}`);
  assert.ok(
    conGa4.impacto! < sinGa4.impacto!,
    `con GA4 y 1.240 sesiones con interacción el impacto debe ser menor que con 10.867 clics potenciales (${conGa4.impacto} vs ${sinGa4.impacto})`,
  );
});

test('una página con cero sesiones con interacción no infla el impacto', () => {
  const criteria = deriveCriteria(alert(), market, undefined, undefined, {
    sessions: 0,
    engagedSessions: 0,
    engagementRate: 0,
    source: 'GA4',
  });
  // Sin sesiones utilizables cae al respaldo de clics, y así se declara.
  assert.ok(criteria.impacto! > 0);
});

test('la NSM satélite sube la cobertura de datos al sumarse a GSC y DataForSEO', () => {
  const solo = scoreOpportunity(deriveCriteria(alert(), market));
  const completo = scoreOpportunity(
    deriveCriteria(
      alert(),
      market,
      { volume: 1_000_000, primaryQuery: 'constancia de situacion fiscal', source: 'DATAFORSEO' },
      { query: 'x', alegraRank: null, paaCount: 3, paaQuestions: [], topDomains: [], costUsd: 0.002 },
      { sessions: 2220, engagedSessions: 1240, engagementRate: 0.56, source: 'GA4' },
    ),
  );
  assert.ok(completo.coverage > solo.coverage);
});
