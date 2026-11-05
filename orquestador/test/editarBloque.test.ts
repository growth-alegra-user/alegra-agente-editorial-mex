/**
 * Edición de una sección sobre el HTML vivo.
 *
 * Lo que se prueba es la garantía, no la redacción: el bloque tocado cambia y
 * TODO lo demás queda igual. Si el ancla no existe o está repetida, no se toca
 * nada: adivinar el bloque es peor que no editar.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  agregarSeccion,
  dividirEnBloques,
  elegirBloque,
  reemplazarSeccion,
  renderSeccion,
  validarSeccion,
} from '../src/drafts/editarBloque.ts';
import { generateSeccion } from '../src/llm/seccion.ts';

const ARTICULO = [
  '<p>Entrada con la keyword: alegra vs contalink.</p>',
  '<h2>Comparativa rápida en cinco criterios</h2>',
  '<p>Texto de la comparativa.</p>',
  '<table><tr><td>Precio</td><td>$590</td></tr><tr><td>RFC</td><td>5</td></tr></table>',
  '<h2>Precios y planes</h2>',
  '<p>Los planes publicados en pesos mexicanos.</p>',
  '<h2>Preguntas frecuentes</h2>',
  '<h3>¿Cuál es más barato?</h3>',
  '<p>Depende del volumen de facturas.</p>',
].join('\n');

const seccion = {
  h2: 'Precios y planes',
  paragraphs: [
    'Los planes de las dos plataformas se publican en pesos mexicanos y cambian el número de usuarios, el tope de facturas y los módulos incluidos. Comparar la mensualidad sin mirar el costo a doce meses es la forma más común de elegir mal, porque el plan barato se queda corto en el mes de mayor emisión y obliga a subir de nivel justo cuando más facturas se emiten.',
    'Haz el ejercicio con tu pico de emisión: si en diciembre emites trescientas facturas y el plan económico topa en cien, el precio real es el del plan superior aunque once meses vivas holgado. Ese número —no el promedio— es el que decide, y conviene revisarlo cada año porque el volumen de una pyme crece con la plantilla.',
  ],
  component: {
    type: 'table' as const,
    headers: ['Plan', 'Tope de facturas'],
    rows: [['Inicial', '100'], ['Pro', '300']],
  },
};

test('el artículo se parte por sus H2 y la introducción queda aparte', () => {
  const bloques = dividirEnBloques(ARTICULO);
  assert.equal(bloques[0]?.ancla, null);
  assert.deepEqual(bloques.slice(1).map((b) => b.ancla), ['Comparativa rápida en cinco criterios', 'Precios y planes', 'Preguntas frecuentes']);
});

test('la hipótesis elige el bloque por su H2, no por orden de aparición', () => {
  assert.equal(elegirBloque(ARTICULO, 'actualizar la sección de precios y planes')?.ancla, 'Precios y planes');
  assert.equal(elegirBloque(ARTICULO, 'revisar la comparativa de criterios')?.ancla, 'Comparativa rápida en cinco criterios');
  // Sin coincidencia no se adivina.
  assert.equal(elegirBloque(ARTICULO, 'añadir un calendario de vencimientos'), null);
});

test('reemplazar una sección deja todo lo demás byte a byte igual', () => {
  const fragmento = renderSeccion(seccion);
  const r = reemplazarSeccion(ARTICULO, 'Precios y planes', fragmento);
  assert.equal(r.ok, true, r.error);
  assert.ok(r.html.includes('Tope de facturas'), 'entra el contenido nuevo');
  // La tabla protegida de Otra sección sigue intacta.
  assert.ok(r.html.includes('<table><tr><td>Precio</td><td>$590</td></tr><tr><td>RFC</td><td>5</td></tr></table>'));
  assert.ok(r.html.includes('<h3>¿Cuál es más barato?</h3>'), 'la sección siguiente no se toca');
  assert.ok(r.html.startsWith('<p>Entrada con la keyword'), 'la introducción no se toca');
});

test('un ancla inexistente o repetida no edita nada', () => {
  const frag = renderSeccion(seccion);
  const noExiste = reemplazarSeccion(ARTICULO, 'Sección que no existe', frag);
  assert.equal(noExiste.ok, false);
  assert.equal(noExiste.html, ARTICULO);

  const repetido = `${ARTICULO}\n<h2>Precios y planes</h2><p>Otra vez.</p>`;
  const ambiguo = reemplazarSeccion(repetido, 'Precios y planes', frag);
  assert.equal(ambiguo.ok, false);
  assert.match(ambiguo.error ?? '', /hay 2 secciones/);
});

test('agregar una sección no toca el resto del artículo', () => {
  const r = agregarSeccion(ARTICULO, renderSeccion({ ...seccion, h2: 'Calendario de vencimientos' }));
  assert.ok(r.html.startsWith(ARTICULO));
  assert.ok(r.html.endsWith('</table>') || r.html.includes('Calendario de vencimientos'));
});

test('una sección corta o sin párrafos no se acepta', () => {
  assert.ok(validarSeccion({ h2: 'X', paragraphs: ['corto'] }).some((e) => /dos párrafos/.test(e)));
  assert.ok(validarSeccion({ h2: 'X', paragraphs: ['uno dos tres', 'cuatro cinco seis'] }).some((e) => /demasiado corta/.test(e)));
  assert.ok(validarSeccion({ h2: '', paragraphs: seccion.paragraphs }).some((e) => /no tiene H2/.test(e)));
  assert.deepEqual(validarSeccion(seccion as never), []);
});

test('el generador acepta la sección válida a la primera', async () => {
  let llamadas = 0;
  const r = await generateSeccion(
    { baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' },
    { consulta: 'alegra vs contalink', titulo: 'Alegra vs Contalink', url: 'https://blog.alegra.com/mexico/alegra-vs-contalink/', modo: 'reemplazar', anclaActual: 'Precios y planes', instruccion: 'actualizar precios' },
    async () => {
      llamadas += 1;
      return { ok: true, text: JSON.stringify(seccion), latencyMs: 1 };
    },
  );
  assert.equal(r.ok, true, r.error);
  assert.equal(llamadas, 1);
  assert.equal(r.seccion?.component?.type, 'table');
});

test('un componente mal formado se descarta en vez de romper el bloque', async () => {
  const r = await generateSeccion(
    { baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' },
    { consulta: 'q', titulo: 't', url: 'u', modo: 'reemplazar', anclaActual: 'Precios y planes', instruccion: 'x' },
    async () => ({
      ok: true,
      text: JSON.stringify({ ...seccion, component: { type: 'table', headers: ['uno'], rows: [] } }),
      latencyMs: 1,
    }),
  );
  assert.equal(r.ok, true, r.error);
  assert.equal(r.seccion?.component, undefined);
});
