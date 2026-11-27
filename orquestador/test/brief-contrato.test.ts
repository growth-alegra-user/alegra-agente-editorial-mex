/**
 * El brief como contrato, no como sugerencia.
 *
 * Antes el brief proponía una estructura y el redactor hacía lo que quería: el
 * brief se pagaba y no mandaba. Ahora el esqueleto (H2 con sus H3), los enlaces
 * con su texto ancla y los productos comparados son obligatorios, y el
 * evaluador comprueba sección por sección que se cumplieron.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { generateBrief, validateBrief, type Brief } from '../src/llm/brief.ts';
import type { LlmConfig, LlmResponse } from '../src/llm/client.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';

const cfg: LlmConfig = { baseUrl: 'https://x/v1', apiKey: 'k', alias: 'editorial-core' };

const alerta = (): ScoredAlert =>
  ({
    kind: 'CTR_COLLAPSE',
    marketId: 'mx',
    url: 'https://blog.alegra.com/mexico/alegra-vs-contalink/',
    current: { clicks: 5, impressions: 14626, ctr: 0.0003, position: 6.4 },
    previous: null,
    severity: 'ROJO',
    detector: 'test',
    signals: { impressions: 14626, lostClicksEstimate: 289 },
    evidence: [],
    score: { band: 'ALTA', score: 80, scoreRaw: 80, maxPossible: 100, coverage: 1, criteria: {}, missingCriteria: [], penalties: [], confidence: 0.6 },
    action: 'INTERVENIR',
  }) as unknown as ScoredAlert;

const market = {
  id: 'mx',
  countryCode: 'MX',
  locale: 'es-MX',
  currency: 'MXN',
  currencySymbol: '$',
  host: 'blog.alegra.com',
  basePath: '/mexico',
  tone: { person: 'cercano', register: 'profesional' },
  officialSources: [],
} as never;

const brief = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  intent: 'comparativa',
  causes: [{ claim: 'el snippet no dice nada del precio', evidenceIds: ['gsc.ctr'] }],
  temporality: 'estructural',
  commodityAssessment: 'genérico',
  recommendedType: 'INTERVENIR',
  confidence: 0.7,
  risks: [],
  kpis: ['CTR +2pp en 28 días'],
  outline: [
    { h2: 'Contalink y Alegra: qué es cada uno', purpose: 'situar', h3: ['Para quién es cada sistema'] },
    { h2: 'Precios y planes en México', purpose: 'comparar coste', h3: ['Qué incluye cada plan'] },
    { h2: 'Facturación y soporte', purpose: 'comparar operación', h3: [] },
  ],
  productosComparados: ['Alegra', 'Contalink'],
  interlinks: [
    { anchor: 'software de contabilidad', url: 'https://blog.alegra.com/mexico/contabilidad/', motivo: 'contexto' },
    { anchor: 'cómo facturar en el SAT', url: 'https://blog.alegra.com/mexico/facturacion-electronica/', motivo: 'trámite' },
  ],
  faqs: ['¿Cuál es más barato?', '¿Cuál factura más rápido?', '¿Cuál tiene soporte en español?'],
  leadMagnet: null,
  missingData: [],
  ...over,
});

const ids = new Set(['gsc.ctr', 'gsc.position']);

test('un outline sin H3 no se acepta: el artículo volvería a improvisar la estructura', () => {
  const outline = (brief().outline as Array<Record<string, unknown>>).map((o) => ({ ...o, h3: [] }));
  const r = validateBrief({ ...brief(), outline }, ids);
  assert.equal(r.brief, undefined);
  assert.ok(r.errors.some((e) => /ningún H3/.test(e)), r.errors.join(' | '));
});

test('un outline de dos secciones no es un esqueleto', () => {
  const dos = (brief().outline as unknown[]).slice(0, 2);
  const r = validateBrief({ ...brief(), outline: dos }, ids);
  assert.equal(r.brief, undefined);
  assert.ok(r.errors.some((e) => /al menos 3 H2/.test(e)));
});

test('el brief no propone «Preguntas frecuentes»: esa sección la construye el sistema', () => {
  const outline = [...(brief().outline as unknown[]), { h2: 'Preguntas frecuentes', purpose: 'x', h3: [] }];
  const r = validateBrief({ ...brief(), outline }, ids);
  assert.ok(r.errors.some((e) => /Preguntas frecuentes/.test(e)));
});

test('un interlink con URL inventada se rechaza', () => {
  const urls = new Set(['https://blog.alegra.com/mexico/contabilidad/']);
  const r = validateBrief(
    { ...brief(), interlinks: [{ anchor: 'precios', url: 'https://blog.alegra.com/mexico/precios-inventados/', motivo: 'x' }] },
    ids,
    { urlsPermitidas: urls },
  );
  assert.equal(r.brief, undefined);
  assert.ok(r.errors.some((e) => /fuera de la lista/.test(e)));
});

test('con URLs reales, los interlinks del brief pasan y traen su ancla', () => {
  const urls = new Set([
    'https://blog.alegra.com/mexico/contabilidad/',
    'https://blog.alegra.com/mexico/facturacion-electronica/',
  ]);
  const r = validateBrief(brief(), ids, { urlsPermitidas: urls });
  assert.ok(r.brief, r.errors.join(' | '));
  assert.equal(r.brief!.interlinks[0]?.anchor, 'software de contabilidad');
});

test('una comparativa sin productos declarados se rechaza', () => {
  const r = validateBrief({ ...brief(), productosComparados: ['Alegra'] }, ids, { comparativa: true });
  assert.equal(r.brief, undefined);
  assert.ok(r.errors.some((e) => /al menos 2 productos/.test(e)));
});

test('el prompt del brief ofrece solo las URLs internas reales y pide H3', async () => {
  let prompt = '';
  const fake = async (_c: LlmConfig, req: { user: string }): Promise<LlmResponse> => {
    prompt = req.user;
    return { ok: true, text: JSON.stringify(brief()), latencyMs: 1 };
  };
  const r = await generateBrief(cfg, alerta(), market, fake, {
    urlsInternas: [
      { url: 'https://blog.alegra.com/mexico/contabilidad/', title: 'Contabilidad' },
      { url: 'https://blog.alegra.com/mexico/facturacion-electronica/', title: 'Facturación' },
    ],
    comparativa: true,
  });
  assert.equal(r.ok, true, r.error);
  assert.match(prompt, /https:\/\/blog\.alegra\.com\/mexico\/contabilidad\//);
  assert.match(prompt, /H3/);
  assert.equal(r.brief?.outline.length, 3);
  assert.deepEqual(r.brief?.productosComparados, ['Alegra', 'Contalink']);
});

test('un outline corto se corrige una vez y no se pierde la corrida', async () => {
  let llamadas = 0;
  const corto = { ...brief(), outline: [{ h2: 'Solo una', purpose: 'x', h3: ['y'] }] };
  const fake = async (): Promise<LlmResponse> => {
    llamadas += 1;
    return { ok: true, text: JSON.stringify(llamadas === 1 ? corto : brief()), latencyMs: 1 };
  };
  const r = await generateBrief(cfg, alerta(), market, fake);
  assert.equal(r.ok, true, r.error);
  assert.equal(llamadas, 2);
  assert.equal(r.brief?.outline.length, 3);
});

test('un brief válido no gasta una segunda llamada', async () => {
  let llamadas = 0;
  const fake = async (): Promise<LlmResponse> => {
    llamadas += 1;
    return { ok: true, text: JSON.stringify(brief()), latencyMs: 1 };
  };
  const r = await generateBrief(cfg, alerta(), market, fake);
  assert.equal(r.ok, true, r.error);
  assert.equal(llamadas, 1);
  const b: Brief = r.brief!;
  assert.equal(b.outline[0]?.h3[0], 'Para quién es cada sistema');
});

test('el brief debe asignar cada secundaria a una sola sección', () => {
  const outline = [
    { h2: 'Contalink y Alegra: qué es cada uno', purpose: 'situar', h3: ['Para quién es'], keywords: ['software de contabilidad'] },
    { h2: 'Precios y planes en México', purpose: 'comparar coste', h3: ['Qué incluye'], keywords: ['precio contalink'] },
    { h2: 'Facturación y soporte', purpose: 'comparar operación', h3: [], keywords: ['facturacion electronica mexico'] },
  ];
  const ok = validateBrief({ ...brief(), outline }, ids, { secundarias: ['software de contabilidad', 'precio contalink'] });
  assert.equal(ok.errors.length, 0, `sin asignaciones pendientes: ${ok.errors.join(' · ')}`);

  const falta = validateBrief({ ...brief(), outline }, ids, { secundarias: ['software de contabilidad', 'opinion de cumplimiento'] });
  assert.match(falta.errors.join(' '), /«opinion de cumplimiento» no está asignada/);

  const doble = validateBrief(
    { ...brief(), outline: outline.map((o, i) => (i === 2 ? { ...o, keywords: [...o.keywords, 'precio contalink'] } : o)) },
    ids,
    { secundarias: ['precio contalink'] },
  );
  assert.match(doble.errors.join(' '), /asignada a 2 secciones/);
});

test('la corrección obligatoria viaja al prompt del brief', async () => {
  let prompt = '';
  const fake = async (_c: LlmConfig, req: { user: string }): Promise<LlmResponse> => {
    prompt = req.user;
    return { ok: true, text: JSON.stringify(brief()), latencyMs: 1 };
  };
  const r = await generateBrief(cfg, alerta(), market, fake, {
    enfasis: 'el esqueleto anterior no respondía a «consultar rfc»',
  });
  assert.equal(r.ok, true, r.error);
  assert.match(prompt, /CORRECCIÓN OBLIGATORIA: el esqueleto anterior no respondía a «consultar rfc»/);
});
