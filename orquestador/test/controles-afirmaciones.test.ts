/**
 * Controlo lo que estos módulos prometen:
 *  - los controles generales van a todos los mercados; los de remisiones, solo a México;
 *  - un control no se convierte en afirmación legal (el bloque lo dice explícitamente);
 *  - una fuente se lee, y «no existe» no se confunde con «no hay acceso» ni con PDF;
 *  - una afirmación solo se aprueba si la cifra aparece en el texto de la fuente.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { bloqueControles, cargarControles, fuentesCitadas } from '../src/editorial/controles.ts';
import { leerFuente } from '../src/jobs/fuentes.ts';
import { extraerAfirmaciones, verificarAfirmacion, verificarArticulo } from '../src/drafts/afirmaciones.ts';
import { loadCatalog } from '../src/jobs/research.ts';

test('los controles generales aplican a los tres mercados; los de remisiones, solo a México', () => {
  for (const mercado of ['mx', 'pa', 've']) {
    const c = cargarControles('config/editorial', mercado);
    assert.ok(c.generales.length >= 10, `${mercado}: faltan controles generales`);
  }
  const mx = cargarControles('config/editorial', 'mx');
  const ids = mx.mercado.map((m) => m.id);
  for (const id of ['efos-69b', 'diot-32-viii', 'constancia-83-ix', 'remision-29', 'carta-porte-2-7-7']) {
    assert.ok(ids.includes(id), `México debería tener el control ${id}`);
  }
  for (const mercado of ['pa', 've']) {
    assert.equal(cargarControles('config/editorial', mercado).mercado.length, 0, `${mercado} no hereda los controles de México`);
  }
});

test('el bloque del prompt se declara criterio, no norma, y nombra el mercado', () => {
  const mx = bloqueControles(cargarControles('config/editorial', 'mx'), 'mx');
  assert.match(mx, /CRITERIOS DE REVISIÓN/);
  assert.match(mx, /no son afirmaciones del artículo/i);
  assert.match(mx, /Solo para MX/);
  assert.match(mx, /CFF art\. 69-B/);
  assert.match(mx, /No los apliques a otros mercados|no los apliques a otros mercados/i);

  const pa = bloqueControles(cargarControles('config/editorial', 'pa'), 'pa');
  assert.equal(/CFF art\. 69-B/.test(pa), false, 'Panamá no puede recibir los controles de México');
});

test('cada fuente citada por un control existe en el catálogo del mercado', () => {
  for (const mercado of ['mx', 'pa', 've']) {
    const c = cargarControles('config/editorial', mercado);
    const catalogo = new Set(loadCatalog('config/official-sources', mercado).map((f) => f.id));
    for (const id of fuentesCitadas(c)) {
      assert.ok(catalogo.has(id), `${mercado}: el control cita «${id}», que no está en el catálogo`);
    }
  }
});

// ── Lectura de fuentes ───────────────────────────────────────────────────────
const respuesta = (estado: number, tipo: string, cuerpo = ''): Response =>
  new Response(cuerpo, { status: estado, headers: { 'content-type': tipo } });

test('la lectura distingue texto, PDF, fuente que no existe y fallo de acceso', async () => {
  const texto = await leerFuente('https://sat.gob.mx/x', async () => respuesta(200, 'text/html; charset=utf-8', '<p>Tasa del 16 %</p>'));
  assert.equal(texto.estado, 'texto');
  assert.match(String(texto.texto), /Tasa del 16/);

  const pdf = await leerFuente('https://diputados.gob.mx/x.pdf', async () => respuesta(200, 'application/pdf'));
  assert.equal(pdf.estado, 'pdf');

  const noExiste = await leerFuente('https://sat.gob.mx/falta', async () => respuesta(404, 'text/html'));
  assert.equal(noExiste.estado, 'no_existe');

  const bloqueada = await leerFuente('https://asambleanacional.gob.ve/x', async () => respuesta(403, 'text/html'));
  assert.equal(bloqueada.estado, 'sin_acceso');

  const caida = await leerFuente('https://asambleanacional.gob.ve/y', async () => {
    throw new Error('The operation was aborted due to timeout');
  });
  assert.equal(caida.estado, 'sin_acceso');
  assert.match(String(caida.motivo), /no se pudo conectar/);
});

// ── Afirmaciones ─────────────────────────────────────────────────────────────
const articulo = `<p>El aguinaldo debe pagarse antes del 20 de diciembre y equivale a 15 días de salario.
<a href="https://www.diputados.gob.mx/LeyesBiblio/pdf/LFT.pdf">Ley Federal del Trabajo</a></p>
<p>El ITBMS general es del 7 % en Panamá.</p>`;

test('extrae las frases con cifra u obligación y les atribuye el enlace del párrafo', () => {
  const a = extraerAfirmaciones(articulo);
  assert.ok(a.length >= 2, `esperaba al menos dos afirmaciones, hay ${a.length}`);
  const primera = a.find((x) => x.frase.includes('aguinaldo'));
  assert.ok(primera, 'la frase del aguinaldo debería detectarse');
  assert.deepEqual(primera?.cifras, ['20', '15']);
  assert.equal(primera?.enlaces.length, 1);
});

test('sin enlace, la afirmación queda pendiente y no se aprueba', () => {
  const a = extraerAfirmaciones(articulo).find((x) => x.frase.includes('ITBMS'))!;
  const r = verificarAfirmacion(a, new Map());
  assert.equal(r.veredicto, 'pendiente');
  assert.match(r.motivo, /no enlaza ninguna fuente externa/);
});

test('una fuente en PDF no aprueba: queda pendiente con el motivo correcto', async () => {
  const a = extraerAfirmaciones(articulo).find((x) => x.frase.includes('aguinaldo'))!;
  const lectura = await leerFuente(a.enlaces[0]!, async () => respuesta(200, 'application/pdf'));
  const r = verificarAfirmacion(a, new Map([[lectura.url, lectura]]));
  assert.equal(r.veredicto, 'pendiente');
  assert.match(r.motivo, /PDF/);
});

test('una fuente ilegible por acceso se distingue de una que no existe', async () => {
  const a = extraerAfirmaciones(articulo).find((x) => x.frase.includes('aguinaldo'))!;
  const sinAcceso = await leerFuente(a.enlaces[0]!, async () => respuesta(403, 'text/html'));
  const r1 = verificarAfirmacion(a, new Map([[sinAcceso.url, sinAcceso]]));
  assert.match(r1.motivo, /fallo de acceso/);

  const inexistente = await leerFuente(a.enlaces[0]!, async () => respuesta(404, 'text/html'));
  const r2 = verificarAfirmacion(a, new Map([[inexistente.url, inexistente]]));
  assert.match(r2.motivo, /no existe/);
});

test('solo se aprueba si la cifra aparece en el texto de la fuente', async () => {
  const a = extraerAfirmaciones(articulo).find((x) => x.frase.includes('aguinaldo'))!;

  const sinCifra = await leerFuente(a.enlaces[0]!, async () =>
    respuesta(200, 'text/html', '<p>La Ley Federal del Trabajo regula el aguinaldo de los trabajadores.</p>'),
  );
  const pendiente = verificarAfirmacion(a, new Map([[sinCifra.url, sinCifra]]));
  assert.equal(pendiente.veredicto, 'pendiente');
  assert.match(pendiente.motivo, /no contiene la cifra/);

  const conCifra = await leerFuente(a.enlaces[0]!, async () =>
    respuesta(
      200,
      'text/html',
      '<p>Los trabajadores tendrán derecho a un aguinaldo anual que deberá pagarse antes del día 20 de diciembre y equivaldrá a 15 días de salario.</p>',
    ),
  );
  const ok = verificarAfirmacion(a, new Map([[conCifra.url, conCifra]]));
  assert.equal(ok.veredicto, 'respaldada');
  assert.match(ok.motivo, /aparecen en el texto de la fuente/);
});

test('el resumen del artículo separa respaldadas, pendientes y contradichas', async () => {
  const lectura = await leerFuente('https://www.diputados.gob.mx/LeyesBiblio/pdf/LFT.pdf', async () => respuesta(200, 'application/pdf'));
  const v = verificarArticulo(articulo, new Map([[lectura.url, lectura]]));
  assert.ok(v.afirmaciones.length >= 2);
  assert.equal(v.resumen.respaldada, 0);
  assert.equal(v.resumen.pendiente, v.afirmaciones.length);
});
