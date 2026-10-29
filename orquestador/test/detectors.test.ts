import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectCtrCollapse, detectPositionDrop, detectQuickWin, sortAlerts } from '../src/core/detectors.ts';
import type { Market, Metrics } from '../src/core/types.ts';

const market: Market = {
  id: 'mx',
  countryCode: 'MX',
  host: 'blog.alegra.com',
  basePath: '/mexico',
  locale: 'es-MX',
  languageCode: 'es',
  currency: 'MXN',
  currencySymbol: '$',
  timezone: 'America/Mexico_City',
  gscProperty: 'sc-domain:alegra.com',
  ga4PropertyId: null,
  wpSiteKey: 'MX',
  dfsLocation: 'Mexico',
  tone: { person: 'tercera persona', register: 'x' },
  officialSources: [],
  competitors: [],
  ctrBenchmarks: [
    { maxPosition: 1, expectedCtr: 0.25 },
    { maxPosition: 3, expectedCtr: 0.14 },
    { maxPosition: 6, expectedCtr: 0.08 },
    { maxPosition: 10, expectedCtr: 0.05 },
    { maxPosition: 20, expectedCtr: 0.025 },
  ],
  alerts: {
    minImpressions: 2000,
    ctrCollapseFactor: 0.5,
    positionDropMin: 5,
    quickWinMinPosition: 4,
    quickWinMaxPosition: 15,
    minQuickWinImpressions: 2000,
    minLostClicks: 300,
    thinTractionAgeDays: 14,
    thinTractionMaxImpressions: 100,
    thinTractionMaxAgeDays: 120,
  },
};

const m = (clicks: number, impressions: number, position: number): Metrics => ({
  clicks,
  impressions,
  ctr: impressions > 0 ? clicks / impressions : 0,
  position,
});

test('detecta CTR roto cuando hay impresiones altas y CTR muy bajo', () => {
  // Caso real de México: 68.484 impresiones, 225 clics, posición 6,5.
  const alerts = detectCtrCollapse(
    [{ url: 'https://blog.alegra.com/mexico/como-cambiar-mi-regimen-fiscal/', current: m(225, 68484, 6.5), previous: null }],
    market,
  );
  assert.equal(alerts.length, 1);
  const a = alerts[0]!;
  assert.equal(a.kind, 'CTR_COLLAPSE');
  assert.equal(a.severity, 'ROJO');
  assert.ok(a.signals.lostClicksEstimate! > 3000, 'debe estimar miles de clics no capturados');
  assert.ok(a.evidence.length >= 3);
});

test('no alerta si el CTR está en línea con la posición', () => {
  const alerts = detectCtrCollapse(
    [{ url: 'https://blog.alegra.com/mexico/bien/  ', current: m(4000, 68000, 6.5), previous: null }],
    market,
  );
  assert.equal(alerts.length, 0);
});

test('ignora páginas por debajo del mínimo de impresiones', () => {
  const alerts = detectCtrCollapse(
    [{ url: 'https://blog.alegra.com/mexico/poca/', current: m(1, 500, 6.5), previous: null }],
    market,
  );
  assert.equal(alerts.length, 0);
});

test('detecta caída de posición de 5 o más puestos', () => {
  const alerts = detectPositionDrop(
    [{ url: 'https://blog.alegra.com/mexico/x/', current: m(100, 20000, 9.5), previous: m(300, 22000, 4.0) }],
    market,
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.signals.drop, 5.5);
});

test('no alerta una caída menor al umbral', () => {
  const alerts = detectPositionDrop(
    [{ url: 'https://blog.alegra.com/mexico/x/', current: m(100, 20000, 5.0), previous: m(120, 20000, 4.0) }],
    market,
  );
  assert.equal(alerts.length, 0);
});

test('detecta quick win en posición 4-15 con volumen', () => {
  const alerts = detectQuickWin(
    [{ url: 'https://blog.alegra.com/mexico/qw/', current: m(200, 6000, 8), previous: null }],
    market,
  );
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0]!.signals.upsideClicksToTop3! > 0);
});

test('el orden pone primero lo rojo y luego lo más visto', () => {
  const a = {
    kind: 'QUICK_WIN' as const, marketId: 'mx', url: 'a', current: m(1, 9000, 8), previous: null,
    severity: 'AMARILLO' as const, detector: 'd', signals: {}, evidence: [],
  };
  const b = {
    kind: 'CTR_COLLAPSE' as const, marketId: 'mx', url: 'b', current: m(1, 100, 8), previous: null,
    severity: 'ROJO' as const, detector: 'd', signals: {}, evidence: [],
  };
  const sorted = sortAlerts([a, b]);
  assert.equal(sorted[0]!.severity, 'ROJO');
});
