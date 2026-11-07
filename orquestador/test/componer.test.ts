import { test } from 'node:test';
import assert from 'node:assert/strict';

import { componerArticulo, revisarGuia, type ContenidoGuia } from '../src/drafts/componer.ts';
import { coberturaDeTexto, insertarRespuestaRapida } from '../src/llm/respuesta.ts';
import { datosClave, respuestaRapida, tabla } from '../src/drafts/componentes-guia.ts';

const articulo: ContenidoGuia = {
  h1: 'Cómo cambiar mi régimen fiscal en el SAT',
  intro: ['<p>Si el SAT te notificó que ya no perteneces al RESICO, tienes que actualizar tu régimen.</p>'],
  respuestaRapida: { respuesta: 'Presenta el aviso de actualización de actividades en línea con tu e.firma.', aclaracion: 'Es gratuito y se refleja de inmediato.' },
  secciones: [
    {
      h2: '¿Qué es el cambio de régimen fiscal?',
      parrafos: ['<p>Es el trámite con el que actualizas tu situación ante el SAT.</p>'],
      componentes: [
        {
          tipo: 'datos',
          datos: [
            { value: '$3.5 millones de pesos', label: 'Límite RESICO' },
            { value: '15 minutos', label: 'Duración del trámite' },
          ],
          fuente: { nombre: 'SAT', url: 'https://www.sat.gob.mx/', fecha: 'noviembre de 2026' },
        },
      ],
    },
    { h2: 'Pasos', parrafos: ['<p>El trámite tiene tres pasos.</p>'], componentes: [{ tipo: 'pasos', items: [{ titulo: 'Entra al portal', texto: 'Con tu e.firma.' }] }] },
  ],
  faqs: [{ pregunta: '¿Tiene costo?', respuesta: 'No, el trámite es gratuito.' }],
  fuentes: [{ nombre: 'SAT', url: 'https://www.sat.gob.mx/' }],
  resumen: 'Actualiza tu régimen en línea, sin costo, en menos de 15 minutos.',
  cta: { titulo: 'Factura sin errores', texto: 'Alegra calcula tus impuestos.', url: 'https://alegra.com/mx', boton: 'Prueba gratis' },
};

test('el artículo sigue el orden de la guía', () => {
  const html = componerArticulo(articulo);
  const pos = (m: string): number => html.indexOf(m);
  assert.ok(pos('<h1>') < pos('aria-label="Respuesta rápida"'), 'respuesta rápida después del H1');
  assert.ok(pos('aria-label="Respuesta rápida"') < pos('<h2>'), 'respuesta rápida antes del primer H2');
  assert.ok(pos('datos-clave-titulo') > pos('<h2>'), 'datos clave dentro del primer H2');
  assert.ok(pos('Preguntas frecuentes') < pos('<h2>Fuentes'), 'FAQs antes de fuentes');
  assert.ok(pos('<h2>Fuentes') < pos('En resumen'), 'fuentes antes del resumen');
  assert.ok(pos('En resumen') < pos('Conoce Alegra'), 'CTA al final');
});

test('el artículo NO lleva índice: lo genera WordPress', () => {
  const html = componerArticulo(articulo);
  assert.equal(/toc-block|ez-toc|Índice/i.test(html), false);
});

test('la cita de la fuente va al pie del bloque de datos clave', () => {
  const html = componerArticulo(articulo);
  assert.match(html, /Fuente: <a href="https:\/\/www\.sat\.gob\.mx\/"/);
  assert.ok(html.indexOf('Fuente:') > html.indexOf('24–72') || html.indexOf('Fuente:') > html.indexOf('Límite RESICO'));
});

test('datos clave: máximo cuatro y nunca uno solo', () => {
  const cuatro = datosClave([
    { value: '1', label: 'a' },
    { value: '2', label: 'b' },
    { value: '3', label: 'c' },
    { value: '4', label: 'd' },
    { value: '5', label: 'e' },
  ]);
  assert.equal((cuatro.match(/<article/g) ?? []).length, 4);
});

test('la tabla lleva scope y contenedor con scroll', () => {
  const html = tabla(['Concepto', 'Valor'], [['Tasa', '7 %'], ['Plazo', '30 días']], 'DGI');
  assert.match(html, /scope="col"/);
  assert.match(html, /scope="row"/);
  assert.match(html, /overflow-x:auto/);
  assert.match(html, /<figcaption/);
});

test('la respuesta rápida se coloca antes del primer H2', () => {
  const html = insertarRespuestaRapida('<p>intro</p><h2>Sección</h2><p>x</p>', respuestaRapida('Respuesta.'));
  assert.ok(html.indexOf('Respuesta rápida') < html.indexOf('<h2>'));
});

test('la respuesta rápida se rechaza si inventa palabras', () => {
  const texto = 'El trámite es gratuito y se hace en línea con la e.firma del contribuyente.';
  const inventada = coberturaDeTexto('El trámite requiere cita presencial y pago de derechos notariales.', texto);
  const propia = coberturaDeTexto('El trámite es gratuito y se hace en línea con la e.firma.', texto);
  assert.ok(inventada < 0.7, `cobertura inventada ${inventada}`);
  assert.ok(propia >= 0.7, `cobertura propia ${propia}`);
});

test('revisarGuia detecta lo que falta', () => {
  const flojo = '<h1>T</h1><p>texto</p>';
  const r = revisarGuia(flojo);
  assert.equal(r.ok, false);
  assert.ok(r.fallos.some((f) => f.includes('respuesta rápida')));

  const bueno = revisarGuia(componerArticulo(articulo));
  assert.equal(bueno.ok, true, bueno.fallos.join(' · '));
});

test('revisarGuia rechaza un índice propio', () => {
  const html = `${componerArticulo(articulo)}<!-- wp:rank-math/toc-block {"title":"Contenido"} /-->`;
  const r = revisarGuia(html);
  assert.ok(r.fallos.some((f) => f.includes('índice')));
});

test('revisarGuia exige contenedor con scroll en las tablas', () => {
  const html = `${componerArticulo(articulo)}\n<table><tr><td>sin contenedor</td></tr></table>`;
  const r = revisarGuia(html);
  assert.ok(r.fallos.some((f) => f.includes('desplazamiento horizontal')));
});
