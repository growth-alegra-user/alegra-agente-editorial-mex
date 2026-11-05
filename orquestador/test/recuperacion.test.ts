/**
 * Reponer un bloque perdido desde el historial de WordPress.
 *
 * Lo importante: se repone el activo EXACTO (misma tabla, mismo contenido), se
 * coloca al final de la sección donde vivía, y el gate queda limpio. Si no está
 * en ninguna revisión, se dice cuál falta en vez de fallar «algo se perdió».
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { gateRegresion, inventarioActivos } from '../src/drafts/preservacion.ts';
import { buscarEnRevisiones, reponerActivosPerdidos, seccionConActivo } from '../src/drafts/recuperacion.ts';

const TABLA = '<table><tr><th>Plan</th><th>Tope</th></tr><tr><td>Inicial</td><td>100</td></tr><tr><td>Pro</td><td>300</td></tr></table>';

const PUBLICADO = [
  '<p>Comparativa de Alegra y Contalink.</p>',
  '<h2>Precios y planes</h2>',
  '<p>Los planes cambian el tope de facturas.</p>',
  TABLA,
  '<h2>Preguntas frecuentes</h2>',
  '<p>Depende del volumen.</p>',
].join('\n');

// La propuesta perdió la tabla (la reescribió sin ella).
const PROPUESTA = [
  '<p>Comparativa de Alegra y Contalink.</p>',
  '<h2>Precios y planes</h2>',
  '<p>Los planes cambian el tope de facturas.</p>',
  '<h2>Preguntas frecuentes</h2>',
  '<p>Depende del volumen.</p>',
].join('\n');

const revision = { id: 4411, modified: '2026-11-04T10:00:00', html: PUBLICADO };

test('la sección que contenía el activo se identifica en la revisión', () => {
  const tabla = inventarioActivos(PUBLICADO).find((a) => a.tipo === 'TABLA')!;
  const s = seccionConActivo(PUBLICADO, tabla.assetId);
  assert.equal(s?.seccion, 'Precios y planes');
});

test('se busca la revisión más nueva que todavía tenga el activo', () => {
  const tabla = inventarioActivos(PUBLICADO).find((a) => a.tipo === 'TABLA')!;
  const masNuevaSinTabla = { id: 4412, modified: '2026-11-04T11:00:00', html: PROPUESTA };
  const encontrado = buscarEnRevisiones(tabla.assetId, [masNuevaSinTabla, revision]);
  assert.equal(encontrado?.revisionId, 4411);
});

test('la tabla perdida se repone al final de su sección y el gate queda limpio', () => {
  const tabla = inventarioActivos(PUBLICADO).find((a) => a.tipo === 'TABLA')!;
  const antes = inventarioActivos(PUBLICADO);
  const perdida = gateRegresion(antes, inventarioActivos(PROPUESTA));
  assert.equal(perdida.bloqueado, true, 'sin recuperar, el gate bloquea');

  const r = reponerActivosPerdidos({ htmlPropuesta: PROPUESTA, faltantes: [tabla], revisiones: [revision] });
  assert.equal(r.recuperados.length, 1);
  assert.equal(r.recuperados[0]?.revisionId, 4411);
  assert.match(r.recuperados[0]?.destino ?? '', /Precios y planes/);

  assert.equal(gateRegresion(antes, inventarioActivos(r.html)).bloqueado, false);

  // La tabla vuelve dentro de su sección, no al final del artículo.
  const iTabla = r.html.indexOf('<table');
  const iPreguntas = r.html.indexOf('Preguntas frecuentes');
  assert.ok(iTabla > 0 && iTabla < iPreguntas, 'la tabla queda antes de la sección siguiente');
  // Y el texto original no se duplica.
  assert.equal(r.html.match(/Los planes cambian el tope de facturas/g)?.length, 1);
});

test('si la sección desapareció, el activo va al final y se dice dónde', () => {
  const sinSeccion = '<p>Comparativa.</p><h2>Preguntas frecuentes</h2><p>Depende.</p>';
  const tabla = inventarioActivos(PUBLICADO).find((a) => a.tipo === 'TABLA')!;
  const r = reponerActivosPerdidos({ htmlPropuesta: sinSeccion, faltantes: [tabla], revisiones: [revision] });
  assert.equal(r.recuperados.length, 1);
  assert.equal(r.recuperados[0]?.destino, 'final del artículo');
  assert.ok(r.html.trimEnd().endsWith('</table>'));
});

test('si ninguna revisión lo tiene, se nombra el activo en vez de fallar en abstracto', () => {
  const tabla = inventarioActivos(PUBLICADO).find((a) => a.tipo === 'TABLA')!;
  const r = reponerActivosPerdidos({ htmlPropuesta: PROPUESTA, faltantes: [tabla], revisiones: [] });
  assert.equal(r.recuperados.length, 0);
  assert.deepEqual(r.sinRevision, [`tabla ${tabla.assetId}`]);
  assert.equal(r.html, PROPUESTA, 'no se toca nada si no hay de dónde recuperar');
});
