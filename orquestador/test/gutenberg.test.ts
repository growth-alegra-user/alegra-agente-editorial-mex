import test from 'node:test';
import assert from 'node:assert/strict';
import { htmlABloques, trocear, contarBloques } from '../src/drafts/gutenberg.ts';

const textoDe = (h: string): string =>
  h
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('un párrafo sin atributos se convierte en bloque de párrafo', () => {
  const out = htmlABloques('<p>Hola mundo.</p>');
  assert.equal(out, '<!-- wp:paragraph -->\n<p>Hola mundo.</p>\n<!-- /wp:paragraph -->');
});

test('un H2 sin atributos se convierte en bloque de encabezado con su clase', () => {
  const out = htmlABloques('<h2>¿Qué es?</h2>');
  assert.match(out, /^<!-- wp:heading -->/);
  assert.match(out, /<h2 class="wp-block-heading">¿Qué es\?<\/h2>/);
  assert.match(out, /<!-- \/wp:heading -->$/);
});

test('un elemento con atributos queda como bloque HTML, no como bloque nativo', () => {
  const out = htmlABloques('<h2 id="x" style="color:red">Título con estilo</h2>');
  assert.match(out, /^<!-- wp:html -->/);
  assert.equal((out.match(/wp:heading/g) ?? []).length, 0, 'no debe inventar un heading nativo');
});

test('un componente con hijos anidados no se parte en trozos', () => {
  const html = '<div class="caja"><section><h2>Dentro</h2><p>Texto</p></section></div>';
  const out = htmlABloques(html);
  assert.equal((out.match(/<!-- wp:html -->/g) ?? []).length, 1, 'un solo bloque para todo el componente');
  assert.match(out, /<section><h2>Dentro<\/h2><p>Texto<\/p><\/section>/);
});

test('el texto se conserva exactamente', () => {
  const html =
    '<p>Uno con <strong>negrita</strong> y <a href="https://ejemplo.com">un enlace</a>.</p>\n' +
    '<h2>Sección</h2>\n<p>Dos.</p>\n<ul style="padding:0"><li>a</li><li>b</li></ul>';
  const out = htmlABloques(html);
  assert.equal(textoDe(out), textoDe(html));
});

test('las listas con hijos quedan completas dentro de su bloque', () => {
  const out = htmlABloques('<ul style="margin:0"><li>uno</li><li>dos</li></ul>');
  assert.match(out, /<ul style="margin:0"><li>uno<\/li><li>dos<\/li><\/ul>/);
});

test('los delimitadores quedan balanceados', () => {
  const html = '<p>a</p><div class="x"><p>b</p></div><h3>c</h3><table><tr><td>d</td></tr></table>';
  const out = htmlABloques(html);
  const abre = (out.match(/<!--\s+wp:[a-z-]+/g) ?? []).length;
  const cierra = (out.match(/<!--\s+\/wp:[a-z-]+/g) ?? []).length;
  assert.equal(abre, cierra);
});

test('es idempotente: lo que ya tiene bloques no se vuelve a envolver', () => {
  const previo = '<!-- wp:paragraph -->\n<p>Ya tiene bloques.</p>\n<!-- /wp:paragraph -->';
  assert.equal(htmlABloques(previo), previo);
});

test('el interruptor EDITORIAL_BLOQUES=0 devuelve el HTML intacto', () => {
  const html = '<p>Sin bloques.</p>';
  process.env.EDITORIAL_BLOQUES = '0';
  try {
    assert.equal(htmlABloques(html), html);
  } finally {
    delete process.env.EDITORIAL_BLOQUES;
  }
});

test('cuenta nativos y html para diagnóstico', () => {
  const r = contarBloques('<p>a</p><h2>b</h2><div class="x">c</div>');
  assert.equal(r.nativos, 2);
  assert.equal(r.html, 1);
});

test('trocear no pierde texto suelto entre elementos', () => {
  const trozos = trocear('texto suelto <p>párrafo</p>');
  assert.equal(trozos.length, 2);
  assert.equal(trozos[0]?.clase, 'texto');
  assert.equal(trozos[1]?.clase, 'elemento');
});
