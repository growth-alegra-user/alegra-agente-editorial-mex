/**
 * La fuente oficial la pone el sistema.
 *
 * México, 6-nov: tres intentos fallidos por «fuente_oficial» (MUST_COVER). El
 * modelo recibe la URL verificada y no la enlaza, porque además tiene prohibido
 * inventar enlaces externos. Un dato verificado no es redacción: se inyecta.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { esDominioOficial, gateCompletitud, matrizCobertura } from '../src/jobs/completitud.ts';
import { fuentesOficiales } from '../src/drafts/html.ts';
import { matchSources, type OfficialSource } from '../src/jobs/research.ts';
import { puntuarSeo } from '../src/drafts/rankmath-score.ts';

const articulo = '<h2>Qué es</h2><p>Texto de la guía fiscal con la explicación del trámite.</p>';
const sat = { url: 'https://www.sat.gob.mx/consultas/21995/conoce-los-cambios-del-cfdi-4.0', title: 'SAT — CFDI 4.0' };

test('una guía fiscal sin fuente oficial no pasa la matriz', () => {
  const r = gateCompletitud(articulo, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx'));
  assert.equal(r.aprobado, false);
  assert.ok(r.faltantes.some((f) => f.id === 'fuente_oficial'));
});

test('el bloque de fuente oficial la satisface sin tocar la redacción', () => {
  const html = `${articulo}\n${fuentesOficiales([sat])}`;
  const r = gateCompletitud(html, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx'));
  assert.equal(r.faltantes.some((f) => f.id === 'fuente_oficial'), false, 'la matriz la da por cubierta');
  assert.match(html, /href="https:\/\/www\.sat\.gob\.mx/);
});

test('el bloque escapa el título y no inventa dominios', () => {
  const html = fuentesOficiales([{ url: 'https://www.sat.gob.mx/x', title: 'SAT — <CFDI> & "guía"' }]);
  assert.match(html, /&lt;CFDI&gt;/);
  assert.match(html, /Fundamentos|Fuente oficial/);
});

// México, 18-nov: «remisiones» falló tres veces por `fuente_oficial`. El catálogo
// entregó www.gob.mx, el sistema lo inyectó y la puerta lo rechazó: la lista de
// dominios era fija y no incluía el portal que el propio catálogo declara.
test('el dominio público del país cuenta como fuente oficial', () => {
  for (const url of [
    'https://www.gob.mx/sat/prensa/constancia-de-situacion-fiscal-022-2025',
    'https://www.imss.gob.mx/buzonimss',
    'https://www.sat.gob.mx/consultas/1',
    'https://css.gob.pa/',
    'https://www.saren.gob.ve/',
    'https://www.asambleanacional.gob.ve/noticias',
  ]) {
    assert.equal(esDominioOficial(url), true, `debería contar: ${url}`);
  }
  for (const url of [
    'https://blog.alegra.com/mexico/tarjeta-de-identificacion-patronal-tip-imss/',
    'https://www.crowe.com/mx/noticias',
    'https://eluniversal.com.mx/nota',
  ]) {
    assert.equal(esDominioOficial(url), false, `no debería contar: ${url}`);
  }
});

test('la URL que entrega el catálogo satisface la puerta de fuente oficial', () => {
  const gob = { url: 'https://www.gob.mx/sat/prensa/constancia-de-situacion-fiscal-022-2025', title: 'SAT — trámite' };
  const html = `${articulo}\n${fuentesOficiales([gob])}`;
  const r = gateCompletitud(html, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx'));
  assert.equal(r.faltantes.some((f) => f.id === 'fuente_oficial'), false);
});

test('sin fuente que cubra el tema no se entrega una fuente de otro tema', () => {
  const catalogo: OfficialSource[] = [
    { id: 'csf', title: 'Constancia de situación fiscal', institution: 'SAT', url: 'https://www.gob.mx/sat/x', covers: ['constancia de situación fiscal'] },
  ];
  assert.deepEqual(matchSources(catalogo, 'remisiones'), []);
  assert.equal(matchSources(catalogo, 'constancia de situación fiscal').length, 1);
});

test('un tema sin autoridad competente no bloquea por fuente; uno fiscal sí', () => {
  const concept = gateCompletitud(articulo, matrizCobertura('CONCEPT_GUIDE', 'mx', { fuenteOficialOpcional: true }));
  assert.equal(concept.faltantes.some((f) => f.id === 'fuente_oficial' && f.nivel === 'MUST_COVER'), false);

  const tax = gateCompletitud(articulo, matrizCobertura('TAX_OR_COMPLIANCE_GUIDE', 'mx', { fuenteOficialOpcional: true }));
  assert.equal(tax.faltantes.some((f) => f.id === 'fuente_oficial' && f.nivel === 'MUST_COVER'), true);
  assert.equal(tax.aprobado, false);
});

test('la densidad dice cuántas apariciones sobran', () => {
  const palabra = 'remisiones';
  const relleno = Array.from({ length: 1000 }, () => 'palabra').join(' ');
  const html = `<p>${palabra} ${palabra} ${palabra} ${palabra} ${relleno}</p>`;
  const p = puntuarSeo({
    html,
    title: `Qué son las ${palabra} y para qué sirven en la empresa`,
    metaDescription: `Las ${palabra} son un documento interno que registra la entrega de bienes y sirve para controlar inventario, reclamos y trazabilidad en la operación diaria.`,
    slug: `que-es-${palabra}`,
    primaryKeyword: palabra,
    secondaryKeywords: [],
    palabras: 1004,
    tieneImagen: true,
  });
  assert.equal(p.densidad.apariciones, 4);
  assert.equal(p.densidad.maximo, 25, '2,5 % de 1.004 palabras con keyword de una palabra');
  assert.equal(p.densidad.porcentaje > 0.5, false, 'cuatro apariciones no llegan al mínimo: el dato se informa, no se inventa');
});

// ── Catálogos de fuentes: toda URL que el catálogo declara tiene que pasar la puerta
//
// El 18-nov la puerta rechazó justo la URL que el catálogo entregaba. Esta prueba
// cierra esa clase de error: si mañana se añade una fuente en un dominio que la
// puerta no acepta, falla aquí y no en la corrida.
test('toda fuente del catálogo de cada mercado pasa la puerta de fuente oficial', async () => {
  const { loadCatalog } = await import('../src/jobs/research.ts');
  for (const mercado of ['mx', 'pa', 've']) {
    const catalogo = loadCatalog('config/official-sources', mercado);
    assert.ok(catalogo.length >= 4, `${mercado}: el catálogo necesita fuentes`);
    const dominios = [
      ...new Set(
        catalogo
          .map((s: { url: string }) => {
            try {
              return new URL(s.url).hostname.toLowerCase().replace(/^www\./, '');
            } catch {
              return '';
            }
          })
          .filter(Boolean),
      ),
    ];
    for (const fuente of catalogo) {
      assert.equal(
        esDominioOficial(fuente.url, dominios),
        true,
        `${mercado}/${fuente.id}: la puerta no acepta ${fuente.url}`,
      );
      assert.ok(fuente.covers.length > 0, `${mercado}/${fuente.id}: sin «covers» nunca se elige`);
      assert.ok(fuente.institution.trim().length > 0, `${mercado}/${fuente.id}: falta la institución`);
    }
  }
});
