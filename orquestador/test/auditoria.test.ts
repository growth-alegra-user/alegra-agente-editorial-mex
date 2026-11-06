/**
 * Etapa 2 — auditoría on-page.
 *
 * Se prueba que cada hallazgo salga de una cuenta reproducible y que la keyword
 * dueña no sea una variante con año (que caduca en enero) ni una consulta de
 * marca.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { auditarOnPage, elegirKeywords, h1De, primerParrafo } from '../src/editorial/auditoria.ts';
import type { EvidenciaEtapa1 } from '../src/editorial/estrategia.ts';

const consulta = (query: string, impresiones: number, clics: number, posicion: number) => ({
  query,
  clics,
  impresiones,
  ctr: impresiones > 0 ? clics / impresiones : 0,
  posicion,
});

const ev = (consultas: EvidenciaEtapa1['consultas'] = []): EvidenciaEtapa1 => ({
  market: 'mx',
  url: 'https://blog.alegra.com/mexico/practicas-indebidas-al-emitir-facturas',
  consultas,
  consultasPrevias: [],
  contenido: { palabras: 4800, h2: 9, h3: 16, tablas: 0, enlacesInternos: 6, enlacesExternos: 14, elementosLista: 46 },
  canibalizacion: [],
  diasPublicada: 45,
});

const html = [
  '<p>Las prácticas indebidas al emitir facturas son conductas que el SAT prohíbe.</p>',
  '<h1>Prácticas indebidas al emitir facturas en México</h1>',
  '<h2>Qué dice el SAT</h2><p>El SAT y el CFDI 4.0 se rigen por el RFC y el CFF.</p>',
  '<a href="https://www.sat.gob.mx/noticias/20572">SAT</a>',
].join('');

test('la keyword dueña promedia variantes con año y descarta marca', () => {
  const k = elegirKeywords(
    ev([
      consulta('prácticas indebidas en la emisión de facturas 2026', 52, 1, 5.5),
      consulta('prácticas indebidas en la emisión de facturas', 36, 1, 5.5),
      consulta('"alegra" "prueba gratis"', 30, 0, 2.5),
    ]),
  );
  assert.equal(k.principal, 'prácticas indebidas en la emisión de facturas', 'sin año: no caduca en enero');
  assert.equal(k.impresionesPrincipal, 88, 'las dos variantes se suman');
  assert.ok(!k.secundarias.some((s) => /alegra/i.test(s.query)), 'la marca no es keyword del tema');
});

test('sin consultas no inventa keyword dueña', () => {
  const k = elegirKeywords(ev([]));
  assert.equal(k.principal, null);
  assert.match(k.motivo, /no tiene consultas/);
});

test('un artículo enumerable sin tabla es un hallazgo ALTA', () => {
  const a = auditarOnPage({ ev: ev([]), html, title: 'Prácticas indebidas al emitir facturas en México', anioVigente: 2026 });
  const h = a.hallazgos.find((x) => x.id === 'sin_tabla_en_contenido_enumerable');
  assert.ok(h);
  assert.equal(h.gravedad, 'ALTA');
  assert.match(h.detalle, /0 tablas/);
});

test('el año viejo se detecta y se pide actualizar', () => {
  const a = auditarOnPage({
    ev: ev([]),
    html: `<p>En 2024 el SAT publicó el listado.</p><a href="https://www.sat.gob.mx/x">SAT</a>`,
    title: 'Título',
    anioVigente: 2026,
  });
  assert.ok(a.hallazgos.some((h) => h.id === 'anio_desactualizado'));
});

test('sin fuente oficial es ALTA; con fuente no aparece', () => {
  const sin = auditarOnPage({ ev: ev([]), html: '<p>texto</p>', title: 'T', anioVigente: 2026 });
  assert.ok(sin.hallazgos.some((h) => h.id === 'sin_fuente_oficial'));

  const con = auditarOnPage({ ev: ev([]), html, title: 'T', anioVigente: 2026 });
  assert.ok(!con.hallazgos.some((h) => h.id === 'sin_fuente_oficial'));
});

test('solo el vocabulario núcleo genera hallazgo por falta de entidades', () => {
  const sinNucleo = auditarOnPage({
    ev: ev([]),
    html: '<p>Un texto sin siglas fiscales.</p><a href="https://www.sat.gob.mx/x">SAT</a>',
    title: 'T',
    anioVigente: 2026,
  });
  const h = sinNucleo.hallazgos.find((x) => x.id === 'entidades_nucleo_ausentes');
  assert.ok(h);
  assert.match(h.detalle, /CFDI|RFC/);

  // IMSS o INFONAVIT pueden faltar sin que sea un problema editorial.
  assert.ok(!sinNucleo.hallazgos.some((x) => /IMSS/.test(x.detalle)));
});

test('los hallazgos salen ordenados por gravedad', () => {
  const a = auditarOnPage({ ev: ev([]), html: '<p>texto</p>', title: 'x'.repeat(90), anioVigente: 2026 });
  const graves = a.hallazgos.map((h) => h.gravedad);
  const orden = { ALTA: 0, MEDIA: 1, BAJA: 2 } as const;
  const valores = graves.map((g) => orden[g]);
  assert.deepEqual(valores, [...valores].sort((x, y) => x - y));
});

test('sin datos de pago se declara lo que no se pudo verificar', () => {
  const a = auditarOnPage({ ev: ev([]), html, title: 'T', anioVigente: 2026 });
  assert.equal(a.noVerificable.length, 3);
  assert.ok(a.noVerificable.some((n) => /SERP/.test(n)));
});

test('el H1 y el primer párrafo se leen del HTML', () => {
  assert.match(h1De(html, 'respaldo'), /Prácticas indebidas/);
  assert.match(primerParrafo(html), /SAT/);
});
