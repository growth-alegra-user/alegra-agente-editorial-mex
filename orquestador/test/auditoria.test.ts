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
  '<p>Las prácticas indebidas al emitir facturas son conductas que el SAT prohíbe expresamente y que puede sancionar con multas por cada comprobante no emitido.</p>',
  '<h1>Prácticas indebidas al emitir facturas en México</h1>',
  '<h2>Qué dice el SAT</h2><p>El SAT y el CFDI 4.0 se rigen por el RFC y el CFF.</p>',
  '<a href="https://www.sat.gob.mx/noticias/20572">SAT</a>',
].join('');

test('la keyword dueña se usa con año si así la busca la gente', () => {
  const k = elegirKeywords(
    ev([
      consulta('prácticas indebidas en la emisión de facturas 2026', 88, 2, 5.5),
      consulta('practicas indebidas sat', 46, 0, 6.0),
      consulta('"alegra" "prueba gratis"', 30, 0, 2.5),
    ]),
  );
  assert.equal(k.principal, 'prácticas indebidas en la emisión de facturas 2026', 'con año: es la consulta que Google premia');
  assert.equal(k.impresionesPrincipal, 88);
  assert.ok(!k.secundarias.some((s2) => /alegra/i.test(s2.query)), 'la marca no es keyword del tema');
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

test('el H1 se lee del HTML y cae al título del post si no hay H1', () => {
  assert.match(h1De(html, 'respaldo'), /Prácticas indebidas/);
  assert.equal(h1De('<p>sin encabezado</p>', 'Título del post'), 'Título del post');
});

test('el primer parrafo es el del articulo, no el de las migas de pan', () => {
  const conMigas = [
    '<nav><p>Inicio > Impuestos > ITBMS</p></nav>',
    '<h1>ITBMS en Panama</h1>',
    '<p>Cada mes, miles de empresas panamenas presentan su declaracion de ITBMS ante la DGI y necesitan hacerlo bien.</p>',
  ].join('');
  const p1 = primerParrafo(conMigas);
  assert.match(p1, /ITBMS/, 'un parrafo corto de navegacion no puede hacer saltar el chequeo como falso positivo');
  assert.doesNotMatch(p1, /Inicio/);
});

test('la intencion fiscal no queda en ambigua', async () => {
  const { clasificarIntencion } = await import('../src/jobs/atribucion.ts');
  assert.equal(clasificarIntencion('itbms'), 'empresarial');
  assert.equal(clasificarIntencion('cambiar regimen fiscal sat'), 'empresarial');
  assert.equal(clasificarIntencion('nota de entrega'), 'ambigua', 'un documento operativo no es tema fiscal');
});

test('el concepto cuenta en H1 y primer parrafo, no la frase literal', async () => {
  const { cubreConcepto } = await import('../src/editorial/auditoria.ts');
  const parrafo = 'Actualizar tu regimen fiscal en el SAT es uno de los tramites mas urgentes que existe para una pyme.';
  assert.equal(cubreConcepto(parrafo, 'cambiar regimen fiscal sat'), true, 'los cuatro conceptos estan');
  assert.equal(cubreConcepto(parrafo, 'cambiar regimen fiscal sat', 1), false, 'la frase literal no esta: por eso el titulo si se exige');
  assert.equal(cubreConcepto('Un texto sobre vacaciones', 'regimen fiscal sat'), false);
});

test('un articulo que cubre el concepto no genera hallazgo de parrafo', () => {
  const conConcepto = [
    '<h1>Como cambiar mi regimen fiscal en Mexico 2026: paso a paso SAT</h1>',
    '<p>Actualizar tu regimen fiscal en el SAT es uno de los tramites mas urgentes que existe: si no lo haces a tiempo, tus facturas pueden ser rechazadas.</p>',
    '<a href="https://www.sat.gob.mx/x">SAT</a>',
  ].join('');
  const a = auditarOnPage({
    ev: ev([consulta('cambiar regimen fiscal sat', 13857, 400, 5.4)]),
    html: conConcepto,
    title: 'Como cambiar mi regimen fiscal en Mexico 2026: paso a paso SAT',
    anioVigente: 2026,
  });
  assert.ok(!a.hallazgos.some((h) => h.id === 'keyword_no_en_primer_parrafo'));
  assert.ok(!a.hallazgos.some((h) => h.id === 'keyword_no_en_h1'));
  assert.ok(a.hallazgos.some((h) => h.id === 'keyword_no_en_titulo'), 'el titulo si exige la frase: es lo que se corrige');
});
