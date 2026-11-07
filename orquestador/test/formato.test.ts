import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticarFormato, resumenFormato } from '../src/drafts/formato.ts';
import { insertarFicha, textoPlano, valorEnTexto } from '../src/llm/ficha.ts';

const articuloNuevo = [
  '<h1>ITBMS en Panamá</h1>',
  '<p>Cada mes las empresas presentan su declaración de ITBMS ante la DGI y conviene saber las tasas vigentes y los plazos para no acumular multas.</p>',
  '<div class="box"><span class="tag">Dato clave</span><div class="card"><div class="big">7%</div><p>Tasa general</p></div></div>',
  '<h2>Qué es</h2><p>Impuesto indirecto.</p>',
  '<table><tr><td>7%</td><td>General</td></tr></table>',
  '<aside>Nota importante</aside>',
].join('');

const articuloViejo = [
  '<h1>Cómo cambiar mi régimen fiscal</h1>',
  '<p>Un párrafo muy largo de prosa sin ninguna pieza visual que permita escanear el contenido con rapidez y que además se alarga mucho más de lo razonable porque nadie lo partió en dos ni lo convirtió en tabla o en lista.</p>',
  '<h2>Qué es</h2><p>Explicación.</p>',
  '<h2>Requisitos</h2><p>Más prosa.</p>',
].join('');

test('un artículo con ficha y tabla ya está en el formato actual', () => {
  const d = diagnosticarFormato(articuloNuevo);
  assert.equal(d.veredicto, 'NUEVO');
  assert.equal(d.ficha, true);
  assert.equal(d.tablas, 1);
  assert.match(resumenFormato(d), /formato actual/);
});

test('un artículo sin ficha se señala como formato viejo y dice qué falta', () => {
  const d = diagnosticarFormato(articuloViejo);
  assert.equal(d.veredicto, 'VIEJO');
  assert.ok(d.faltantes.some((f) => /ficha de datos clave/.test(f)));
  assert.ok(d.faltantes.some((f) => /tabla/.test(f)));
  assert.match(resumenFormato(d), /formato viejo/);
});

test('un dato que no está en el texto no puede entrar en la ficha', () => {
  const texto = 'El límite de RESICO es de 3.5 millones de pesos al año.';
  assert.equal(valorEnTexto('3.5 millones de pesos', texto), true);
  // El signo de moneda no es dato: se normaliza igual y el valor sigue siendo el
  // del texto. Lo que no puede pasar es una cifra que el artículo no dice.
  assert.equal(valorEnTexto('$3.5 millones de pesos', texto), true);
  assert.equal(valorEnTexto('4.5 millones de pesos', texto), false, 'una cifra que no está, no entra');
  assert.equal(valorEnTexto('1% al 2.5%', texto), false);
});

test('la ficha se inserta después de la introducción y antes del primer H2', () => {
  const html = '<h1>T</h1><p>Intro del artículo con suficiente texto.</p><h2>Primera sección</h2><p>Texto.</p>';
  const salida = insertarFicha(html, {
    title: 'Datos clave',
    tag: 'Dato clave',
    items: [{ value: '7%', label: 'Tasa general' }],
  });
  const posFicha = salida.indexOf('class="box"');
  const posH2 = salida.indexOf('<h2>');
  assert.ok(posFicha > 0 && posH2 > posFicha, 'la ficha va antes del primer H2');
  assert.ok(salida.indexOf('Intro del artículo') < posFicha, 'y después de la introducción');
});

test('sin H2 la ficha va al final, no se pierde', () => {
  const salida = insertarFicha('<h1>T</h1><p>Intro.</p>', { title: 'Datos clave', items: [{ value: '7%', label: 'Tasa' }] });
  assert.ok(salida.includes('class="box"'));
  assert.ok(salida.trimEnd().endsWith('</div>'));
});

test('el texto plano quita etiquetas y conserva las cifras', () => {
  const t = textoPlano('<p>Límite de <strong>$3.5 millones</strong></p><script>var x=1</script>');
  assert.equal(t, 'Límite de $3.5 millones');
});
