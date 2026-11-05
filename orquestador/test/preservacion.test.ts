/**
 * Contrato de preservación: pruebas de prevención (sin red, sin modelo).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearSnapshot, gateRegresion, huboCambioExterno, inventarioActivos } from '../src/drafts/preservacion.ts';

const tablaCufe = `<table><tr><th>Dato</th><th>CUFE</th><th>CAFE</th></tr><tr><td>Uso</td><td>identifica</td><td>autoriza</td></tr></table>`;
const prevalecedor = `<iframe src="https://dgi.mef.gob.pa/prevalidador"></iframe>`;
const fuenteDgi = `<p>Consulta en la <a href="https://dgi.mef.gob.pa/servicios">DGI</a>.</p>`;
const fuenteMexicana = `<p>Según el <a href="https://www.sat.gob.mx/">SAT</a>.</p>`;
const checklist = `<ul><li>Verifica el RUC</li><li>Confirma el tipo</li><li>Revisa el ITBMS</li></ul>`;
const imagen = `<img src="/x.png" alt="Pantalla del prevalidador">`;
const desconocido = `<!-- wp:acf/bloque-marca {"name":"x"} --><div class="marca">bloque de marca</div><!-- /wp:acf/bloque-marca -->`;

const paginaCompleta = [
  '<h2>Qué es el CUFE</h2>',
  '<p>El CUFE identifica la factura.</p>',
  tablaCufe,
  prevalecedor,
  fuenteDgi,
  checklist,
  imagen,
  desconocido,
  '<h2>Preguntas frecuentes</h2>',
  '<h3>¿Caduca?</h3><p>No.</p>',
].join('\n');

const generica = [
  '<h2>Qué es el CUFE</h2>',
  '<p>El CUFE es un código importante para tu empresa.</p>',
  '<h2>Cómo validar</h2>',
  '<p>Ingresa al portal y sigue los pasos.</p>',
].join('\n');

test('1 y 2. la tabla y el checklist sobreviven a una optimización de la introducción', () => {
  const nueva = paginaCompleta.replace('El CUFE identifica la factura.', 'El CUFE es el código único que identifica cada comprobante.');
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(nueva));
  assert.equal(r.bloqueado, false);
  assert.ok(r.conservados >= 5);
});

test('3. la herramienta interactiva permanece', () => {
  const tipos = inventarioActivos(paginaCompleta).filter((a) => a.tipo === 'HERRAMIENTA');
  assert.ok(tipos.length >= 1);
  assert.equal(tipos[0]?.politica, 'PROTECTED');
});

test('4 y 19. un shortcode o bloque desconocido queda protegido y su pérdida bloquea', () => {
  const act = inventarioActivos(paginaCompleta).filter((a) => a.tipo === 'BLOQUE_DESCONOCIDO');
  assert.equal(act.length, 1);
  assert.equal(act[0]?.politica, 'UNKNOWN_PROTECTED');

  const sinBloque = paginaCompleta.replace(desconocido, '');
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(sinBloque));
  assert.equal(r.bloqueado, true);
  assert.ok(r.bloqueos.some((b) => b.codigo === 'UNKNOWN_BLOCK_CHANGE'));
});

test('5. el embed permanece y su pérdida bloquea como activo', () => {
  const sinEmbed = paginaCompleta.replace(prevalecedor, '');
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(sinEmbed));
  assert.ok(r.bloqueos.some((b) => b.codigo === 'ASSET_REMOVAL_BLOCKED' && b.tipo === 'HERRAMIENTA'));
});

test('6 y 7. una fuente oficial solo se elimina con aprobación', () => {
  const sinFuente = paginaCompleta.replace(fuenteDgi, '');
  const bloqueado = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(sinFuente));
  assert.equal(bloqueado.bloqueado, true);
  assert.ok(bloqueado.bloqueos.some((b) => b.codigo === 'SOURCE_REMOVAL_BLOCKED'));

  const fuenteId = inventarioActivos(paginaCompleta).find((a) => a.tipo === 'ENLACE_OFICIAL')!.assetId;
  const aprobado = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(sinFuente), [fuenteId]);
  assert.equal(aprobado.bloqueado, false);
});

test('9. cuatro párrafos genéricos no sustituyen una tabla', () => {
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(generica));
  assert.equal(r.bloqueado, true);
  assert.ok(r.bloqueos.some((b) => b.codigo === 'ASSET_REMOVAL_BLOCKED' && b.tipo === 'TABLA'));
  assert.ok(r.bloqueos.some((b) => b.codigo === 'CONTENT_REGRESSION'));
});

test('10. una tabla actualizada conserva su estructura y mejora los datos', () => {
  const actualizada = paginaCompleta.replace('<td>identifica</td>', '<td>identifica la operación</td>');
  const antes = inventarioActivos(paginaCompleta).filter((a) => a.tipo === 'TABLA');
  const despues = inventarioActivos(actualizada).filter((a) => a.tipo === 'TABLA');
  assert.equal(antes.length, despues.length);
  assert.notEqual(antes[0]?.hash, despues[0]?.hash, 'el hash cambia: es una actualización, no una pérdida');
});

test('11. el snapshot guarda postID, slug, hash y activos', () => {
  const s = crearSnapshot({ postId: 228814, url: 'https://blog.alegra.com/panama/validar-factura-electronica-en-panama/', slug: 'validar-factura-electronica-en-panama', title: 'Validar factura', modifiedGmt: '2026-11-04T12:48:55', html: paginaCompleta });
  assert.equal(s.postId, 228814);
  assert.equal(s.activos.length, inventarioActivos(paginaCompleta).length);
  assert.equal(s.hash.length, 12);
  assert.match(s.html, /CUFE/);
});

test('12. si otro proceso modificó el post, la escritura se bloquea', () => {
  const s = crearSnapshot({ postId: 1, url: 'u', slug: 's', title: 't', modifiedGmt: 'x', html: paginaCompleta });
  assert.equal(huboCambioExterno(s, paginaCompleta), false);
  assert.equal(huboCambioExterno(s, `${paginaCompleta}<p>otro cambio</p>`), true);
});

test('13. el postflight detecta un activo eliminado', () => {
  const publicado = paginaCompleta.replace(tablaCufe, '<p>La tabla se sustituyó por texto.</p>');
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(publicado));
  assert.equal(r.bloqueado, true);
  assert.ok(r.bloqueos.some((b) => b.tipo === 'TABLA'));
});

test('14. el postflight detecta un enlace oficial roto (fuente eliminada)', () => {
  const roto = paginaCompleta.replace(/<p>Consulta en la <a[^>]+>DGI<\/a>\.<\/p>/, '');
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(roto));
  assert.ok(r.bloqueos.some((b) => b.codigo === 'SOURCE_REMOVAL_BLOCKED'));
});

test('16 y 17. una fuente de otro mercado no justifica nada por sí sola', () => {
  const conSat = paginaCompleta.replace('</h2>', '</h2>').concat(fuenteMexicana);
  const antes = inventarioActivos(paginaCompleta);
  const despues = inventarioActivos(conSat);
  const r = gateRegresion(antes, despues);
  assert.equal(r.bloqueado, false, 'añadir una fuente no rompe nada');
  assert.ok(despues.length > antes.length);
});

test('20 y 23. se conserva el activo diferencial; la pérdida de utilidad bloquea', () => {
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(generica));
  const tipos = r.bloqueos.map((b) => b.tipo);
  assert.ok(tipos.includes('TABLA'));
  assert.ok(tipos.includes('HERRAMIENTA'));
  assert.ok(tipos.includes('ENLACE_OFICIAL'));
});

test('caso Panamá: la versión genérica queda bloqueada por completo', () => {
  const r = gateRegresion(inventarioActivos(paginaCompleta), inventarioActivos(generica));
  assert.equal(r.bloqueado, true);
  const codigos = new Set(r.bloqueos.map((b) => b.codigo));
  assert.ok(codigos.has('ASSET_REMOVAL_BLOCKED'));
  assert.ok(codigos.has('SOURCE_REMOVAL_BLOCKED'));
  assert.ok(codigos.has('CONTENT_REGRESSION'));
  assert.equal(r.eliminados >= 5, true);
});

test('el id del activo no cambia cuando WordPress re-serializa el contenido', () => {
  const tabla = '<table><tr><td>Precio</td><td>$590 &amp; IVA</td></tr><tr><td>RFC</td><td>5</td></tr></table>';
  // Misma tabla guardada por WordPress: comentarios de bloque, otra sangría y
  // entidades cambiadas. El activo es el mismo para el lector.
  const reserializada =
    '<!-- wp:table -->\n<table  class="wp-block-table">\n  <tr>\n    <td>Precio</td>\n    <td>$590 &#038; IVA</td>\n  </tr>\n  <tr><td>RFC</td><td>5</td></tr>\n</table>\n<!-- /wp:table -->';

  const a = inventarioActivos(tabla).find((x) => x.tipo === 'TABLA');
  const b = inventarioActivos(reserializada).find((x) => x.tipo === 'TABLA');
  assert.ok(a && b);
  assert.equal(b.assetId, a.assetId, 'el mismo contenido debe dar el mismo id');

  const r = gateRegresion(inventarioActivos(tabla), inventarioActivos(reserializada));
  assert.equal(r.bloqueado, false, JSON.stringify(r.bloqueos));
});

test('si el contenido del activo cambia de verdad, el id cambia y el gate lo ve', () => {
  const antes = '<table><tr><td>Precio</td><td>$590</td></tr></table>';
  const despues = '<table><tr><td>Precio</td><td>$990</td></tr></table>';
  const a = inventarioActivos(antes).find((x) => x.tipo === 'TABLA')!;
  const b = inventarioActivos(despues).find((x) => x.tipo === 'TABLA')!;
  assert.notEqual(b.assetId, a.assetId);
  assert.equal(gateRegresion(inventarioActivos(antes), inventarioActivos(despues)).bloqueado, true);
});
