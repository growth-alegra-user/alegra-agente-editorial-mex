import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyUrl } from '../src/core/url-market.ts';
import { loadMarkets } from '../src/markets.ts';
import { resolve } from 'node:path';

const { markets, inactive, errors } = loadMarkets(resolve(import.meta.dirname, '..', 'config', 'markets'));
/** Para clasificar URLs da igual si el mercado está activo: es un dato, no una corrida. */
const all = [...markets, ...inactive];

test('los seis mercados activos cargan sin errores y España queda inactiva', () => {
  assert.deepEqual(errors, []);
  assert.equal(markets.length, 3);
  // Activos: MX, PA y VE. En pausa: CO, CR, DO y ES (se siguen cargando para poder
  // reactivarlos, pero no entran en clasificación ni en corridas).
  assert.deepEqual(markets.map((m) => m.id).sort(), ['mx', 'pa', 've']);
  assert.deepEqual(inactive.map((m) => m.id).sort(), ['co', 'cr', 'do', 'es']);
});

test('una URL del blog de México se clasifica como México', () => {
  const r = classifyUrl('https://blog.alegra.com/mexico/consultar-diot/', markets);
  assert.equal(r.marketId, 'mx');
  assert.equal(r.reason, 'MATCH');
});

test('la portada del mercado cuenta como el mercado', () => {
  const r = classifyUrl('https://blog.alegra.com/mexico', markets);
  assert.equal(r.marketId, 'mx');
});

test('un host que no es el blog se rechaza aunque la ruta diga /mexico/', () => {
  // Caso real detectado en producción: estos dominios aparecían mezclados con el blog.
  for (const url of [
    'https://www.alegra.com/mexico/',
    'https://www.alegra.com/mexico/herramientas/validador-csd/',
    'https://academy.alegra.com/mexico/tutoriales/alegra-pos/',
    'https://escuela-emprendedores.alegra.com/mexico/facturar-ticket/',
  ]) {
    const r = classifyUrl(url, markets);
    assert.equal(r.marketId, null, `${url} no debe pertenecer al mercado mx`);
    assert.equal(r.reason, 'HOST_NO_ES_BLOG');
  }
});

test('una ruta que empieza igual pero no es el mercado no se asigna', () => {
  const r = classifyUrl('https://blog.alegra.com/mexico-2026/algo/', markets);
  assert.equal(r.marketId, null);
  assert.equal(r.reason, 'SIN_MERCADO');
});

test('cada mercado se distingue de los demás', () => {
  const cases: Array<[string, string]> = [
    ['https://blog.alegra.com/panama/x/', 'pa'],
    ['https://blog.alegra.com/colombia/x/', 'co'],
    ['https://blog.alegra.com/costa-rica/x/', 'cr'],
    ['https://blog.alegra.com/republica-dominicana/x/', 'do'],
    ['https://blog.alegra.com/es/x/', 'es'],
  ];
  for (const [url, expected] of cases) {
    assert.equal(classifyUrl(url, all).marketId, expected, url);
  }
});

test('una URL inválida no rompe la clasificación', () => {
  const r = classifyUrl('no-es-una-url', markets);
  assert.equal(r.reason, 'URL_INVALIDA');
});
