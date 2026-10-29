import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wpConfigFor, type WpConfig } from '../src/connectors/wordpress.ts';
import { detectThinTraction, type ArticleInfo, type PageSeries } from '../src/core/detectors.ts';
import { isAllowed } from '../src/connectors/guard.ts';
import type { Market } from '../src/core/types.ts';
import { readFileSync } from 'node:fs';

const market = JSON.parse(
  readFileSync(new URL('../config/markets/mx.json', import.meta.url), 'utf8'),
) as Market;

const cfg: WpConfig = { baseUrl: 'https://blog.alegra.com/mexico', user: 'u', password: 'p', siteKey: 'MX' };

const article = (url: string, ageDays: number): ArticleInfo => ({
  url,
  date: '2026-09-01T10:00:00',
  modified: '2026-09-01T10:00:00',
  ageDays,
});

const series = (url: string, impressions: number, clicks: number): PageSeries => ({
  url,
  current: { clicks, impressions, ctr: impressions > 0 ? clicks / impressions : 0, position: 20 },
  previous: null,
});

test('sin credenciales el mercado queda sin inventario, no con inventario vacío', () => {
  const m = { wpSiteKey: 'MX', host: 'blog.alegra.com', basePath: '/mexico' };
  assert.equal(wpConfigFor({ ...m, wpSiteKey: null }, {}), null);
  assert.equal(wpConfigFor(m, {}), null);
  assert.equal(wpConfigFor(m, { WP_USER: 'u' }), null);
});

test('una sola credencial sirve para todos los subsitios y la URL se deriva', () => {
  const env = { WP_USER: 'usuario', WP_APP_PASSWORD: 'abcd efgh' };
  const mx = wpConfigFor({ wpSiteKey: 'MX', host: 'blog.alegra.com', basePath: '/mexico' }, env);
  const ve = wpConfigFor({ wpSiteKey: 'VE', host: 'blog.alegra.com', basePath: '/venezuela' }, env);
  assert.ok(mx && ve);
  assert.equal(mx!.baseUrl, 'https://blog.alegra.com/mexico');
  assert.equal(ve!.baseUrl, 'https://blog.alegra.com/venezuela');
  assert.equal(mx!.user, 'usuario');
});

test('una credencial por mercado tiene prioridad sobre la compartida', () => {
  const cfg = wpConfigFor(
    { wpSiteKey: 'MX', host: 'blog.alegra.com', basePath: '/mexico' },
    { WP_USER: 'compartido', WP_APP_PASSWORD: 'x', WP_MX_USER: 'propio', WP_MX_APP_PASSWORD: 'y' },
  );
  assert.equal(cfg!.user, 'propio');
  assert.equal(cfg!.password, 'y');
});

test('el guardia permite crear y actualizar contenido, y bloquea el resto', () => {
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-json/wp/v2/posts').allowed, true);
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-json/wp/v2/types').allowed, true);
  // Escritura acotada: crear borrador y actualizar el contenido de una entrada.
  assert.equal(isAllowed('POST', 'https://blog.alegra.com/mexico/wp-json/wp/v2/posts').allowed, true);
  assert.equal(isAllowed('POST', 'https://blog.alegra.com/mexico/wp-json/wp/v2/posts/19337').allowed, true);
  // Borrado y reemplazo: jamás.
  assert.equal(isAllowed('PUT', 'https://blog.alegra.com/mexico/wp-json/wp/v2/posts/123').allowed, false);
  assert.equal(isAllowed('DELETE', 'https://blog.alegra.com/mexico/wp-json/wp/v2/posts/123').allowed, false);
  // Rutas de administración fuera de la allowlist.
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-json/wp/v2/users').allowed, false);
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-json/rankmath/v1/updateMeta').allowed, false);
});

test('un artículo de 30 días sin ninguna impresión es alerta roja', () => {
  const alerts = detectThinTraction([], [article('https://blog.alegra.com/mexico/nuevo/', 30)], market);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.kind, 'THIN_TRACTION');
  assert.equal(alerts[0]!.severity, 'ROJO');
  assert.equal(alerts[0]!.current.impressions, 0);
  assert.match(alerts[0]!.evidence.join(' '), /no tiene ninguna impresión/);
});

test('un artículo de 10 días todavía no se juzga', () => {
  const alerts = detectThinTraction([], [article('https://blog.alegra.com/mexico/reciente/', 10)], market);
  assert.equal(alerts.length, 0);
});

test('un artículo con tracción suficiente no es alerta', () => {
  const url = 'https://blog.alegra.com/mexico/despega/';
  const alerts = detectThinTraction([series(url, 5_000, 300)], [article(url, 45)], market);
  assert.equal(alerts.length, 0);
});

test('un artículo viejo con poco tráfico no es «sin tracción»: es otro problema', () => {
  const alerts = detectThinTraction([], [article('https://blog.alegra.com/mexico/antiguo/', 400)], market);
  assert.equal(alerts.length, 0);
});

test('cruza la URL de WordPress con la de GSC aunque cambien el anclaje y la barra', () => {
  const url = 'https://blog.alegra.com/mexico/cruce/';
  const alerts = detectThinTraction(
    [series('https://blog.alegra.com/mexico/cruce/#ancla', 5_000, 300)],
    [article(url, 40)],
    market,
  );
  assert.equal(alerts.length, 0, 'debe reconocerlo como el mismo artículo y ver que sí tiene tracción');
});

test('un artículo de 20 días con pocas impresiones queda en amarillo', () => {
  const url = 'https://blog.alegra.com/mexico/flojo/';
  const alerts = detectThinTraction([series(url, 12, 0)], [article(url, 20)], market);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.severity, 'AMARILLO');
});

test('la configuración declarada en el JSON del mercado coincide con el conector', () => {
  assert.equal(cfg.siteKey, 'MX');
  assert.equal(market.wpSiteKey, 'MX');
  assert.ok(market.alerts.thinTractionAgeDays >= 7);
});
