import { test } from 'node:test';
import assert from 'node:assert/strict';
import { puntuarSeo, esAprobado, bloqueantesDe } from '../src/drafts/rankmath-score.ts';

const cuerpo = (palabras: number): string => `<p>${'texto de relleno '.repeat(Math.ceil(palabras / 3))}</p>`;

const bueno = {
  html: [
    '<p>El certifica es la herramienta del SAT para validar la e.firma.</p>',
    '<h2>Que es certifica y para que sirve</h2>',
    '<p>Que es certifica y para que sirve: permite descargar la constancia de situación fiscal.</p>',
    '<table><tr><td>a</td></tr></table>',
    '<h2>Como se instala</h2><h3>Requisitos</h3>',
    '<h2>Errores frecuentes</h2>',
    '<a href="https://blog.alegra.com/mexico/factura">interna uno</a>',
    '<a href="https://blog.alegra.com/mexico/constancia">interna dos</a>',
    '<a href="https://www.sat.gob.mx/certifica">SAT</a>',
    cuerpo(950),
  ].join(''),
  title: 'Que es certifica y para que sirve ante el SAT',
  metaDescription: 'Que es certifica y para que sirve: guía para entender su relación con la e.firma y el SAT en México, con requisitos y errores frecuentes.',
  slug: 'que-es-certifica',
  primaryKeyword: 'que es certifica',
  secondaryKeywords: ['certifica', 'sat'],
  palabras: 950,
  tieneImagen: true,
};

test('un artículo completo supera el mínimo de 76', () => {
  const p = puntuarSeo(bueno);
  assert.ok(p.total >= 76, `salió ${p.total}`);
  assert.equal(esAprobado(p), true);
});

test('sin la keyword en la meta y el primer párrafo no llega al mínimo', () => {
  const p = puntuarSeo({
    ...bueno,
    slug: 'herramienta-sat',
    metaDescription: 'descripción sin la frase clave pero con longitud suficiente para pasar el corte',
    html: bueno.html
      .replace('El certifica es', 'La herramienta es')
      .replace('<h2>Que es certifica y para que sirve</h2>', '<h2>Para que sirve</h2>'),
  });
  assert.ok(p.total < 76, `salió ${p.total}`);
  assert.ok(p.fallidos.some((f) => f.id === 'keyword_meta'));
});

test('un artículo corto pierde los puntos de longitud', () => {
  const p = puntuarSeo({ ...bueno, palabras: 400, html: cuerpo(400) });
  assert.ok(p.fallidos.some((f) => f.id === 'longitud'));
  assert.ok(p.total < puntuarSeo(bueno).total);
});

test('sin enlaces internos baja y se explica por qué', () => {
  const p = puntuarSeo({ ...bueno, html: bueno.html.replace(/<a href="https:\/\/blog[^>]+>[^<]+<\/a>/g, '') });
  assert.ok(p.fallidos.some((f) => f.id === 'enlaces_internos'));
});

test('la puntuación es auditable: cada chequeo dice qué falta', () => {
  const p = puntuarSeo({ ...bueno, titulo: 'x' } as never);
  for (const c of p.chequeos) {
    assert.equal(typeof c.id, 'string');
    assert.equal(typeof c.detalle, 'string');
    assert.ok(c.puntos >= 0);
  }
  assert.equal(p.maximo, 100);
});

test('una densidad fuera de rango bloquea aunque la nota supere el mínimo', () => {
  // El caso que se publicó como «104/100 · OK» con la línea «falla: densidad».
  const p = puntuarSeo({
    ...bueno,
    html: `${bueno.html}<p>${'que es certifica '.repeat(10)}</p>`,
    palabras: 980,
  });
  assert.ok(p.total >= 76, `la nota debería seguir siendo alta: ${p.total}`);
  assert.ok(p.fallidos.some((f) => f.id === 'densidad'), p.fallidos.map((f) => f.id).join(','));
  assert.equal(esAprobado(p), false);
  assert.deepEqual(bloqueantesDe(p).map((f) => f.id), ['densidad']);
});

test('un fallo que no es bloqueante no tumba una nota aprobada', () => {
  // Sin H3 y sin enlaces externos: son avisos, no defectos de publicación.
  const p = puntuarSeo({ ...bueno, html: bueno.html.replace('<h3>Requisitos</h3>', '') });
  assert.ok(p.fallidos.some((f) => f.id === 'h3_presentes'));
  assert.equal(esAprobado(p), true, `no debería bloquear: ${p.total}`);
});
