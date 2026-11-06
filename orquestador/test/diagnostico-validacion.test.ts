/**
 * Diagnóstico de la validación.
 *
 * Dos cosas que costaron una corrida entera (Venezuela, restauración del RIF):
 *  1. El log decía «NO PASA · 0 bloqueante(s) · 0 requisito(s) sin cubrir», sin
 *     forma de saber qué había fallado.
 *  2. El mensaje decía «98/100 por debajo del mínimo 76», que es imposible: una
 *     nota alta no aprueba si un chequeo bloqueante falla.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { puntuarSeo } from '../src/drafts/rankmath-score.ts';
import { resumenEvaluacion, type Evaluacion } from '../src/drafts/evaluacion.ts';
import { accionSobreExistente } from '../src/drafts/wp-draft.ts';

const articulo = (slug: string) => ({
  html: [
    '<p>El rif es el registro fiscal que identifica al contribuyente.</p>',
    '<h2>Que es el rif y para que sirve</h2>',
    '<p>Que es el rif: se tramita en el SENIAT y se usa en cada declaración.</p>',
    '<table><tr><td>a</td></tr></table>',
    '<h2>Como se renueva</h2><h3>Requisitos</h3>',
    '<h2>Errores frecuentes</h2>',
    '<a href="https://blog.alegra.com/venezuela/islr">interna uno</a>',
    '<a href="https://blog.alegra.com/venezuela/iva">interna dos</a>',
    '<a href="https://www.seniat.gob.ve/">SENIAT</a>',
    `<p>${'rif en el seniat '.repeat(160)}</p>`,
  ].join(''),
  title: 'RIF en el SENIAT: cómo renovarlo y qué necesitas',
  metaDescription: 'Cómo renovar el rif en el seniat: requisitos, pasos y errores frecuentes para la persona natural y la empresa venezolana, con verificación en el portal.',
  slug,
  primaryKeyword: 'rif',
  secondaryKeywords: ['seniat'],
  palabras: 950,
  tieneImagen: true,
});

test('en una restauración el slug no se puntúa contra la keyword', () => {
  const slugViejo = 'como-renovar-o-actualizar-el-rif-en-seniat';
  const normal = puntuarSeo({ ...articulo(slugViejo), primaryKeyword: 'renovar el rif' });
  const fijo = puntuarSeo({ ...articulo(slugViejo), primaryKeyword: 'renovar el rif', slugFijo: true });
  const url = (p: ReturnType<typeof puntuarSeo>) => p.chequeos.find((c) => c.id === 'keyword_url');
  assert.equal(url(normal)?.ok, false, 'la frase no está literal en el slug viejo');
  assert.equal(url(fijo)?.ok, true, 'en una restauración el slug lo fija la URL con historial');
  assert.ok(fijo.total > normal.total);
});

test('el resumen nombra el HTML roto en vez de no decir nada', () => {
  const ev = {
    ok: false,
    errores: [],
    avisos: [],
    faltantes: [],
    integridad: { ok: false, problemas: ['p desbalanceado: 12 abiertos, 10 cerrados'] },
    completitud: { aprobado: true, estado: 'COMPLETE' },
    seo: null,
  } as unknown as Evaluacion;
  const texto = resumenEvaluacion(ev);
  assert.match(texto, /NO PASA/);
  assert.match(texto, /p desbalanceado/, 'antes salía «0 bloqueante(s)» y nadie sabía por qué');
});

test('el resumen nombra el bloqueante de SEO y los errores', () => {
  const ev = {
    ok: false,
    errores: ['puntuación SEO 98/100 con bloqueante: densidad. Falla: densidad'],
    avisos: [],
    faltantes: [{ id: 'seo_score', nivel: 'MUST_COVER', descripcion: 'nota mínima' }],
    integridad: { ok: true, problemas: [] },
    completitud: { aprobado: true, estado: 'COMPLETE' },
    seo: { total: 98, chequeos: [], fallidos: [{ id: 'densidad', ok: false, puntos: 6, detalle: 'densidad 4.10 % (0,5-2,5)' }] },
  } as unknown as Evaluacion;
  const texto = resumenEvaluacion(ev);
  assert.match(texto, /bloqueante\(s\): seo_score/);
  assert.match(texto, /con bloqueante: densidad/);
});

test('una entrada publicada no se duplica; un borrador se publica', () => {
  assert.equal(accionSobreExistente('publish'), 'omitir');
  for (const estado of ['draft', 'pending', 'private', 'future']) {
    assert.equal(accionSobreExistente(estado), 'publicar', `${estado} es una URL que Google puede seguir viendo`);
  }
});
