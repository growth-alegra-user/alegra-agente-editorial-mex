import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveCriteria, scoreOpportunity, resolveAction, WEIGHTS, MIN_COVERAGE } from '../src/core/scoring.ts';
import { runAlertas } from '../src/pipeline/alertas.ts';
import type { Alert, Market } from '../src/core/types.ts';

test('los pesos suman 100 y coinciden con el brief', () => {
  const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(total, 100);
  assert.equal(WEIGHTS.demanda, 20);
  assert.equal(WEIGHTS.impacto, 20);
  assert.equal(WEIGHTS.urgencia, 15);
  assert.equal(WEIGHTS.gap, 15);
  assert.equal(WEIGHTS.leadMagnet, 10);
  assert.equal(WEIGHTS.alegra, 10);
  assert.equal(WEIGHTS.aeo, 5);
  assert.equal(WEIGHTS.distribucion, 5);
});

test('con todos los criterios al máximo, la prioridad es alta', () => {
  const r = scoreOpportunity({
    demanda: 1, impacto: 1, urgencia: 1, gap: 1,
    leadMagnet: 1, alegra: 1, aeo: 1, distribucion: 1,
  });
  assert.equal(r.score, 100);
  assert.equal(r.coverage, 1);
  assert.equal(r.band, 'ALTA');
});

test('una URL existente con prioridad alta se interviene, nunca se crea', () => {
  // Regresión: el 28-oct el reporte proponía «crear artículo» sobre URLs que ya
  // existían y rankeaban. Eso duplica contenido en vez de arreglarlo.
  assert.equal(resolveAction('CTR_COLLAPSE', 'ALTA', 1), 'INTERVENIR');
  assert.equal(resolveAction('QUICK_WIN', 'ALTA', 1), 'INTERVENIR');
  assert.equal(resolveAction('POSITION_DROP', 'MEDIA', 1), 'INTERVENIR');
  assert.equal(resolveAction('IMPRESSION_LOSS', 'BAJA', 1), 'BACKLOG');
});

test('los umbrales 75/60/40 se reflejan en la banda', () => {
  const at = (v: number) =>
    scoreOpportunity({
      demanda: v, impacto: v, urgencia: v, gap: v,
      leadMagnet: v, alegra: v, aeo: v, distribucion: v,
    });
  assert.equal(at(0.8).band, 'ALTA');
  assert.equal(at(0.65).band, 'MEDIA');
  assert.equal(at(0.45).band, 'BAJA');
  assert.equal(at(0.3).band, 'DESCARTAR');
});

test('sin cobertura suficiente la acción es NEEDS_DATA, no una puntuación inventada', () => {
  const r = scoreOpportunity({ demanda: 1, impacto: 1 });
  assert.ok(r.coverage < MIN_COVERAGE);
  assert.equal(r.missingCriteria.length, 6);
  assert.equal(resolveAction('CTR_COLLAPSE', r.band, r.coverage), 'NEEDS_DATA');
});

test('los criterios ausentes no cuentan como cero: se declaran aparte', () => {
  const r = scoreOpportunity({ demanda: 1, impacto: 1, urgencia: 1, gap: 1 });
  assert.equal(r.coverage, 0.7);
  assert.deepEqual(r.missingCriteria.sort(), ['aeo', 'alegra', 'distribucion', 'leadMagnet']);
  assert.equal(r.score, 100, 'normalizado sobre lo disponible');
});

test('las penalizaciones restan y cambian la decisión', () => {
  const base = { demanda: 1, impacto: 1, urgencia: 1, gap: 1, leadMagnet: 0.8, alegra: 0.8, aeo: 0.8, distribucion: 0.8 };
  const sin = scoreOpportunity(base);
  const con = scoreOpportunity(base, [{ code: 'X', points: 15, reason: 'prueba' }]);
  assert.ok(con.score < sin.score);
  assert.equal(con.penalties.length, 1);
});

const market = JSON.parse(
  await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('../config/markets/mx.json', import.meta.url), 'utf8'),
  ),
) as Market;

test('el pipeline puntúa alertas y declara los criterios que no puede calcular', () => {
  const alert: Alert = {
    kind: 'CTR_COLLAPSE',
    marketId: 'mx',
    url: 'https://blog.alegra.com/mexico/x/',
    current: { clicks: 225, impressions: 68484, ctr: 225 / 68484, position: 6.5 },
    previous: null,
    severity: 'ROJO',
    detector: 'test',
    signals: { impressions: 68484, ctrRatio: 0.06, lostClicksEstimate: 3199, position: 6.5 },
    evidence: ['x'],
  };
  const criteria = deriveCriteria(alert, market);
  const score = scoreOpportunity(criteria);
  assert.ok(score.score > 0);
  assert.ok(score.missingCriteria.includes('aeo'));
  assert.ok(score.coverage >= 0.6, 'con GSC solo, la cobertura debe permitir decidir');
});

test('el pipeline de alertas no mezcla mercados', () => {
  const result = runAlertas({
    market,
    current: [
      { page: 'https://blog.alegra.com/mexico/uno/', clicks: 100, impressions: 50000, ctr: 0.002, position: 7 },
      { page: 'https://blog.alegra.com/panama/dos/', clicks: 100, impressions: 50000, ctr: 0.002, position: 7 },
      { page: 'https://www.alegra.com/mexico/tres/', clicks: 100, impressions: 50000, ctr: 0.002, position: 7 },
    ],
    previous: [],
    currentWindow: { start: '2026-09-29', end: '2026-10-26' },
    previousWindow: { start: '2026-09-01', end: '2026-09-28' },
  });
  const urls = result.alerts.map((a) => a.url);
  assert.ok(urls.every((u) => u.includes('/mexico/')));
  assert.ok(!urls.some((u) => u.includes('/panama/')), 'una URL de Panamá no puede aparecer en México');
  assert.ok(!urls.some((u) => u.includes('www.alegra.com')), 'una URL de producto no puede aparecer en el blog');
  assert.equal(result.totals.pages, 1);
});

test('un artículo sin impresiones se manda a revisión técnica, no al backlog', () => {
  // Regresión: en Panamá, `/panama/costos-operativos/` (30+ días, 0 impresiones)
  // salía como «al backlog», que en la práctica es archivarlo sin mirarlo.
  assert.equal(resolveAction('THIN_TRACTION', 'BAJA', 1, { zeroImpressions: true }), 'TECHNICAL_REPAIR');
  assert.equal(resolveAction('THIN_TRACTION', 'BAJA', 1, { zeroImpressions: false }), 'BACKLOG');
  assert.equal(resolveAction('CTR_COLLAPSE', 'ALTA', 1, { zeroImpressions: true }), 'INTERVENIR');
});

test('los totales comparan el mercado contra sí mismo, no contra todo el dominio', () => {
  // Regresión del 28-oct: comparar blog-actual contra todo-anterior reportaba
  // una caída de −52,7% cuando la real era −9,8%.
  const result = runAlertas({
    market,
    current: [
      { page: 'https://blog.alegra.com/mexico/uno/', clicks: 1000, impressions: 50000, ctr: 0.02, position: 5 },
    ],
    previous: [
      { page: 'https://blog.alegra.com/mexico/uno/', clicks: 800, impressions: 48000, ctr: 0.017, position: 5 },
      { page: 'https://www.alegra.com/mexico/', clicks: 5000, impressions: 90000, ctr: 0.055, position: 4 },
    ],
    currentWindow: { start: '2026-09-29', end: '2026-10-26' },
    previousWindow: { start: '2026-09-01', end: '2026-09-28' },
  });
  assert.equal(result.totals.clicks, 1000);
  assert.equal(result.totals.pagesPrevious, 1, 'solo cuenta la página del blog en el periodo anterior');
  assert.equal(result.totals.clicksDelta, 0.25, 'la base es 800, no 5.800');
});
