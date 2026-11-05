/**
 * Evaluación extraída del ciclo y bucle de autorreparación enchufado.
 *
 * Lo que se prueba aquí es lo que decide una publicación: un artículo sin el
 * MUST_COVER no pasa, el segundo intento recibe la instrucción quirúrgica con
 * lo que falta, y una comparativa se mide con su matriz (tabla + enlaces a los
 * productos), no con una fuente oficial que para ese tema no existe.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { evaluarArticulo, resumenEvaluacion } from '../src/drafts/evaluacion.ts';
import { repararHastaAprobar } from '../src/drafts/autorreparacion.ts';
import { clasificarTipoEditorial, gateCompletitud, matrizCobertura } from '../src/jobs/completitud.ts';
import { buildUserPrompt, generateDraft, type DraftRequest } from '../src/drafts/generate.ts';
import { renderComponent } from '../src/drafts/html.ts';
import { countComponents } from '../src/drafts/seo.ts';
import type { Market } from '../src/core/types.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';

const SCOPE = { host: 'blog.alegra.com', pathPrefix: '/mexico/' };

const PARRAFO =
  'La constancia de situación fiscal es el documento que acredita ante el SAT tu régimen, tu domicilio y tus actividades económicas. ' +
  'Sin ella no puedes facturar, y una diferencia entre el régimen registrado y el real obliga a corregir antes de presentar la declaración. ' +
  'Los contribuyentes personas físicas y morales deben declarar y presentar sus impuestos con los datos vigentes en 2026. ' +
  'Conviene revisarla cada vez que cambias de domicilio, de régimen o de actividad, porque el documento anterior queda desactualizado.';

const TABLA = '<table><tr><th>Dato</th><th>Qué revisar</th></tr><tr><td>Régimen</td><td>el vigente en 2026</td></tr></table>';

const FISCAL_SIN_FUENTE = [
  '<h1>Constancia de situación fiscal: qué es y cómo obtenerla</h1>',
  `<p>${PARRAFO}</p>`,
  TABLA,
  '<h2>Dónde se descarga</h2>',
  `<p>${PARRAFO}</p>`,
  '<a href="https://blog.alegra.com/mexico/opinion-de-cumplimiento/">Opinión de cumplimiento</a>',
  '<a href="https://blog.alegra.com/mexico/facturacion-electronica/">Facturación electrónica</a>',
].join('\n');

const FISCAL_CON_FUENTE = `${FISCAL_SIN_FUENTE}\n<p>Fuente: <a href="https://www.sat.gob.mx/consultas">SAT — consultas</a></p>`;

test('un artículo fiscal sin fuente oficial no pasa y lo dice primero', () => {
  const ev = evaluarArticulo(FISCAL_SIN_FUENTE, { market: 'mx', scope: SCOPE, senalesTipo: ['constancia de situación fiscal'] });
  assert.equal(ev.tipo, 'TAX_OR_COMPLIANCE_GUIDE');
  assert.equal(ev.ok, false);
  assert.equal(ev.completitud.estado, 'EVIDENCE_REQUIRED');
  const primero = ev.faltantes[0];
  assert.equal(primero?.nivel, 'MUST_COVER');
  assert.ok(ev.faltantes.some((f) => f.id === 'fuente_oficial'), JSON.stringify(ev.faltantes));
  assert.match(resumenEvaluacion(ev), /fuente_oficial/);
});

test('con la fuente oficial el mismo artículo pasa', () => {
  const ev = evaluarArticulo(FISCAL_CON_FUENTE, { market: 'mx', scope: SCOPE, senalesTipo: ['constancia de situación fiscal'] });
  assert.equal(ev.ok, true, `${resumenEvaluacion(ev)} · ${ev.errores.join(' | ')}`);
  assert.equal(ev.completitud.estado, 'COMPLETE');
  assert.equal(ev.integridad.ok, true);
});

test('el bucle repararHastaAprobar corrige solo lo que falta y aprueba en el intento 2', async () => {
  const instrucciones: string[] = [];
  const modelos: string[] = [];
  const r = await repararHastaAprobar<string>({
    generar: async (instruccion, _n, modelo) => {
      instrucciones.push(instruccion);
      modelos.push(modelo);
      return instruccion === '' ? FISCAL_SIN_FUENTE : FISCAL_CON_FUENTE;
    },
    validar: async (html) => {
      const ev = evaluarArticulo(html, { market: 'mx', scope: SCOPE, senalesTipo: ['constancia de situación fiscal'] });
      return { ok: ev.ok, faltantes: ev.faltantes, errores: ev.errores };
    },
    iniciales: { faltantes: [], maxIntentos: 3 },
  });

  assert.equal(r.ok, true, r.motivo);
  assert.equal(r.intentos.length, 2);
  assert.equal(modelos[0], 'principal');
  // El segundo intento recibe la instrucción quirúrgica con el bloqueante.
  assert.match(instrucciones[1] ?? '', /CORRECCIÓN PUNTUAL/);
  assert.match(instrucciones[1] ?? '', /fuente_oficial/);
  assert.match(instrucciones[1] ?? '', /BLOQUEANTES/);
});

test('si nada pasa, el último intento va con el modelo barato y devuelve el motivo', async () => {
  const modelos: string[] = [];
  const r = await repararHastaAprobar<string>({
    generar: async (_instruccion, _n, modelo) => {
      modelos.push(modelo);
      return FISCAL_SIN_FUENTE;
    },
    validar: async (html) => {
      const ev = evaluarArticulo(html, { market: 'mx', scope: SCOPE, senalesTipo: ['constancia de situación fiscal'] });
      return { ok: ev.ok, faltantes: ev.faltantes, errores: ev.errores };
    },
    iniciales: { faltantes: [], maxIntentos: 3 },
  });

  assert.equal(r.ok, false);
  assert.equal(r.agotado, true);
  assert.deepEqual(modelos, ['principal', 'principal', 'barato']);
  assert.match(r.motivo, /fuente_oficial/);
});

// ── COMPARISON: tabla y páginas de producto, no fuente oficial ──────────────

const COMPARATIVA = [
  '<h1>Alegra vs Contalink: cuál conviene para tu empresa</h1>',
  `<p>Comparar Alegra y Contalink sirve para elegir con criterio: las diferencias reales están en el precio por usuario, la facturación electrónica del país y el soporte contable. ${PARRAFO}</p>`,
  '<table><tr><th>Criterio</th><th>Alegra</th><th>Contalink</th></tr><tr><td>Precio</td><td>por plan</td><td>por usuario</td></tr></table>',
  '<p>El criterio de comparación son las diferencias de precio, funciones y soporte; hay una ventaja clara en cada caso.</p>',
  '<a href="https://www.alegra.com/mexico/contabilidad/">Alegra</a>',
  '<a href="https://www.contalink.com/precios">Contalink</a>',
  `<p>${PARRAFO}</p>`,
].join('\n');

const COMPARATIVA_SIN_ENLACES = [
  '<h1>Alegra vs Contalink: cuál conviene para tu empresa</h1>',
  `<p>Comparar Alegra y Contalink sirve para elegir con criterio: las diferencias reales están en el precio por usuario y el soporte. ${PARRAFO}</p>`,
  '<table><tr><th>Criterio</th><th>Alegra</th><th>Contalink</th></tr><tr><td>Precio</td><td>por plan</td><td>por usuario</td></tr></table>',
  '<p>El criterio de comparación son las diferencias de precio y soporte.</p>',
  '<a href="https://blog.alegra.com/mexico/contabilidad/">Contabilidad en Alegra</a>',
  `<p>${PARRAFO}</p>`,
].join('\n');

test('la comparativa se clasifica antes de exigir: no pide fuente oficial', () => {
  assert.equal(clasificarTipoEditorial(['alegra vs contalink']), 'COMPARISON');
  assert.equal(clasificarTipoEditorial(['impuesto sobre la renta 2026']), 'TAX_OR_COMPLIANCE_GUIDE');

  const m = matrizCobertura('COMPARISON', 'mx');
  const fuente = m.requisitos.find((r) => r.id === 'fuente_oficial');
  assert.equal(fuente?.nivel, 'OUT_OF_SCOPE');
  assert.ok(m.requisitos.some((r) => r.id === 'enlaces_productos' && r.nivel === 'MUST_COVER'));
});

test('una comparativa con tabla y dos páginas de producto pasa', () => {
  const ev = evaluarArticulo(COMPARATIVA, { market: 'mx', scope: SCOPE, senalesTipo: ['alegra vs contalink'] });
  assert.equal(ev.tipo, 'COMPARISON');
  assert.equal(ev.ok, true, `${resumenEvaluacion(ev)} · ${ev.errores.join(' | ')}`);
  assert.equal(ev.completitud.estado, 'COMPLETE');
});

test('una comparativa sin enlaces a los productos delata que le falta evidencia', () => {
  const ev = evaluarArticulo(COMPARATIVA_SIN_ENLACES, { market: 'mx', scope: SCOPE, senalesTipo: ['alegra vs contalink'] });
  assert.equal(ev.ok, false);
  assert.equal(ev.completitud.estado, 'EVIDENCE_REQUIRED');
  assert.ok(ev.completitud.faltantes.some((f) => f.id === 'enlaces_productos'));
  // La fuente oficial no es lo que falta: en una comparativa está fuera de alcance.
  assert.ok(!ev.completitud.faltantes.some((f) => f.id === 'fuente_oficial'));

  const m = matrizCobertura('COMPARISON', 'mx');
  assert.equal(gateCompletitud(COMPARATIVA, m).aprobado, true);
});

// ── El prompt pide lo mismo que exige la matriz ─────────────────────────────

const mercado = {
  id: 'mx',
  countryCode: 'MX',
  locale: 'es-MX',
  currency: 'MXN',
  currencySymbol: '$',
  tone: { person: 'tú', register: 'cercano' },
  host: 'blog.alegra.com',
  basePath: '/mexico/',
} as unknown as Market;

const alerta = (slug: string, primaryQuery: string): ScoredAlert =>
  ({
    url: `https://blog.alegra.com/mexico/${slug}/`,
    kind: 'ctr_low',
    severity: 'alta',
    current: { ctr: 0.004, position: 7.2, impressions: 14000, clicks: 56, start: '2026-10-01', end: '2026-10-28' },
    demand: { primaryQuery },
  }) as unknown as ScoredAlert;

const pedir = (alert: ScoredAlert): string =>
  buildUserPrompt({ market: mercado, alert, internalUrls: [] } as DraftRequest);

test('en una comparativa el prompt pide tabla y avisa que las fichas las pone el sistema', () => {
  const prompt = pedir(alerta('alegra-vs-contalink', 'alegra vs contalink'));
  assert.match(prompt, /TIPO DE CONTENIDO: COMPARATIVA/);
  assert.match(prompt, /tabla comparativa con criterios explícitos/);
  assert.match(prompt, /LAS AÑADE EL SISTEMA/);
  assert.match(prompt, /NO busques ni cites una fuente oficial/);
});

test('en una guía fiscal el prompt no mete el bloque de comparativa', () => {
  const prompt = pedir(alerta('constancia-de-situacion-fiscal', 'constancia de situacion fiscal'));
  assert.doesNotMatch(prompt, /TIPO DE CONTENIDO: COMPARATIVA/);
});

// ── Fichas de producto: las aporta el sistema con URLs reales ───────────────

const FICHAS = [
  { url: 'https://www.alegra.com/mexico/contabilidad/', title: 'Alegra — software de facturación en México' },
  { url: 'https://www.contalink.com/', title: 'Contalink — sitio oficial' },
];

test('el bloque de fichas enlaza cada producto y no cuenta como componente del modelo', () => {
  const html = renderComponent({ type: 'enlaces', items: FICHAS });
  assert.match(html, /Fichas de los productos comparados/);
  assert.match(html, /href="https:\/\/www\.contalink\.com\/"/);
  assert.match(html, /rel="nofollow noopener"/);
  assert.equal(countComponents(html), 0, 'las fichas no compiten con el máximo de componentes');
});

test('el generador añade las fichas aunque el modelo las omita', async () => {
  const d = {
    title: 'Alegra vs Contalink: cuál conviene a tu empresa en 2026',
    metaDescription: 'Compara Alegra y Contalink por precio, facturación electrónica, inventario y soporte, y elige con criterio para tu empresa.',
    slug: 'alegra-vs-contalink',
    primaryKeyword: 'alegra vs contalink',
    secondaryKeywords: ['software de facturacion', 'contalink precios'],
    h1: 'Alegra vs Contalink: cuál conviene a tu empresa',
    intro: [PARRAFO],
    sections: [{ h2: 'Alegra vs Contalink: comparativa rápida', paragraphs: [PARRAFO], component: { type: 'table', headers: ['Criterio', 'Qué comparar'], rows: [['Precio', 'costo por usuario']] } }],
    faqs: [],
  };
  const res = await generateDraft(
    { baseUrl: 'https://x/v1', apiKey: 'k', alias: 'a' },
    { market: mercado, alert: alerta('alegra-vs-contalink', 'alegra vs contalink'), internalUrls: [], enlacesProductos: FICHAS } as DraftRequest,
    async () => ({ ok: true, text: JSON.stringify(d), latencyMs: 1, usage: { promptTokens: 10, completionTokens: 20 } }),
  );
  assert.match(res.html ?? '', /Fichas de los productos comparados/);
  assert.match(res.html ?? '', /contalink\.com/);
  // Lo que falló en producción: el gate de comparación ya no puede quejarse de
  // los enlaces de producto cuando el sistema los aporta.
  const gate = gateCompletitud(res.html ?? '', matrizCobertura('COMPARISON', 'mx'));
  assert.equal(gate.faltantes.some((f) => f.id === 'enlaces_productos'), false);
});

test('la matriz de comparación se ajusta a las fichas que existen de verdad', () => {
  const una = matrizCobertura('COMPARISON', 'mx', { minProductos: 1 });
  assert.equal(gateCompletitud(COMPARATIVA_SIN_ENLACES, una).faltantes.some((f) => f.id === 'enlaces_productos'), true);

  const comparativaConUna = COMPARATIVA_SIN_ENLACES.replace(
    '<a href="https://blog.alegra.com/mexico/contabilidad/">Contabilidad en Alegra</a>',
    '<a href="https://www.contalink.com/">Contalink</a>',
  );
  assert.equal(gateCompletitud(comparativaConUna, una).faltantes.some((f) => f.id === 'enlaces_productos'), false);
  // Con dos exigidas, una sola ficha no basta.
  assert.equal(gateCompletitud(comparativaConUna, matrizCobertura('COMPARISON', 'mx')).faltantes.some((f) => f.id === 'enlaces_productos'), true);
});
