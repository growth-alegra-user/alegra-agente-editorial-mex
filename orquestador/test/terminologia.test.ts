/**
 * Terminología del país.
 *
 * Panamá usa SFEP, CUFE, CAFE y PAC (DGI). México usa CFDI y SAT. Un modelo
 * entrenado en México escribe «CFDI» en Panamá si nadie lo impide, y el lector
 * panameño lo nota en la primera línea.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { evaluarArticulo } from '../src/drafts/evaluacion.ts';
import { bloqueTerminologia, terminosAjenos } from '../src/drafts/terminologia.ts';

const PA = { usar: ['SFEP', 'CUFE', 'CAFE', 'PAC'], nunca: ['CFDI', 'SAT', 'RFC', 'DIOT'] };

test('detecta el término ajeno aunque venga con mayúsculas o acentos', () => {
  assert.deepEqual(terminosAjenos('<p>Descarga tu Constancia de Situación Fiscal del SAT.</p>', ['CFDI', 'SAT']), ['SAT']);
  assert.deepEqual(terminosAjenos('<p>El cfdi 4.0 es obligatorio.</p>', PA.nunca), ['CFDI']);
});

test('no confunde palabras que contienen el término', () => {
  // «satélite» no es SAT y «tarifa» no es RIF.
  assert.deepEqual(terminosAjenos('<p>Un satélite y una tarifa distinta.</p>', ['SAT', 'RIF']), []);
});

test('un artículo de Panamá con CFDI no se publica', () => {
  const html = '<h2>Qué es el CFDI</h2><p>El SAT exige el CFDI 4.0 para facturar en Panamá.</p>';
  const ev = evaluarArticulo(html, {
    market: 'pa',
    scope: { host: 'blog.alegra.com', pathPrefix: '/panama' },
    terminologia: PA,
  });
  assert.equal(ev.ok, false);
  const falta = ev.faltantes.find((f) => f.id === 'terminologia_pais');
  assert.ok(falta, 'el término ajeno tiene que ser un requisito accionable');
  assert.match(falta?.descripcion ?? '', /CFDI|SAT/);
  assert.ok(ev.errores.some((e) => /término de otro país/.test(e)));
});

test('un artículo de Panamá con SFEP, CUFE y PAC pasa esa puerta', () => {
  const html = '<h2>Qué es el SFEP</h2><p>La DGI exige el CUFE y el CAFE a través de un PAC para facturar electrónicamente.</p>';
  const ev = evaluarArticulo(html, {
    market: 'pa',
    scope: { host: 'blog.alegra.com', pathPrefix: '/panama' },
    terminologia: PA,
  });
  assert.equal(ev.errores.some((e) => /término de otro país/.test(e)), false);
});

test('en México lo prohibido es lo de Panamá', () => {
  const MX = { usar: ['CFDI', 'SAT'], nunca: ['SFEP', 'CUFE', 'CAFE', 'RUC'] };
  assert.deepEqual(terminosAjenos('<p>Presenta el CUFE en el portal.</p>', MX.nunca), ['CUFE']);
});

test('el bloque de prompt dice qué usar y qué está prohibido', () => {
  const b = bloqueTerminologia(PA, 'PA');
  assert.match(b, /TERMINOLOGÍA DE PA/);
  assert.match(b, /SFEP/);
  assert.match(b, /PROHIBIDO: CFDI, SAT/);
  assert.equal(bloqueTerminologia(undefined, 'PA'), '');
});
