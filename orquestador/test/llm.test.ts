import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEvidence, generateBrief, validateBrief, extractJson } from '../src/llm/brief.ts';
import { llmConfigFromEnv, DEFAULT_ALIAS, type LlmConfig, type LlmResponse } from '../src/llm/client.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';
import type { Market } from '../src/core/types.ts';
import { readFileSync } from 'node:fs';

const market = JSON.parse(
  readFileSync(new URL('../config/markets/mx.json', import.meta.url), 'utf8'),
) as Market;

const alert = (over: Partial<ScoredAlert> = {}): ScoredAlert => ({
  kind: 'CTR_COLLAPSE',
  marketId: 'mx',
  url: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/',
  current: { clicks: 1652, impressions: 250271, ctr: 0.0066, position: 9.3 },
  previous: null,
  severity: 'ROJO',
  detector: 'test',
  signals: { impressions: 250271, lostClicksEstimate: 10867 },
  evidence: [],
  score: {
    band: 'ALTA', score: 86.7, scoreRaw: 86.7, maxPossible: 100, coverage: 1,
    criteria: {}, missingCriteria: [], penalties: [], confidence: 0.67,
  },
  action: 'INTERVENIR',
  ...over,
});

const cfg: LlmConfig = { baseUrl: 'https://x/v1', apiKey: 'k', alias: 'editorial-core' };

const fake = (payload: unknown) => async (): Promise<LlmResponse> => ({
  ok: true,
  text: JSON.stringify(payload),
  latencyMs: 1,
  usage: { promptTokens: 10, completionTokens: 20 },
});

const validBrief = {
  intent: 'informacional',
  causes: [{ claim: 'El empaquetado SERP no genera clic', evidenceIds: ['gsc.ctr', 'gsc.position'] }],
  temporality: 'estructural',
  commodityAssessment: 'genérico',
  recommendedType: 'INTERVENIR',
  confidence: 0.7,
  risks: ['riesgo'],
  kpis: ['CTR +2pp en 30 días'],
  outline: [
    { h2: 'Qué es la constancia de situación fiscal', purpose: 'definir antes de pedirla', h3: ['Para qué sirve'] },
    { h2: 'Cómo obtenerla paso a paso', purpose: 'resolver el trámite', h3: ['Desde el portal del SAT'] },
    { h2: 'Errores frecuentes al descargarla', purpose: 'evitar el rebote', h3: [] },
  ],
  faqs: ['¿Es gratis?'],
  leadMagnet: 'calculadora',
  missingData: ['eventos de lead'],
};

test('el alias por defecto es editorial-core y nunca un modelo real', () => {
  const c = llmConfigFromEnv({ LITELLM_API_KEY: 'k' } as NodeJS.ProcessEnv);
  assert.equal(c.alias, 'editorial-core');
  assert.equal(c.alias, DEFAULT_ALIAS);
  assert.equal(c.baseUrl, 'https://alegra-litellm.alegra.com/v1');
});

test('sin LITELLM_API_KEY falla con mensaje claro', () => {
  assert.throws(() => llmConfigFromEnv({} as NodeJS.ProcessEnv), /LITELLM_API_KEY/);
});

test('la evidencia solo incluye IDs de fuentes que respondieron', () => {
  const sinExtras = buildEvidence(alert());
  assert.deepEqual(sinExtras.map((e) => e.id).sort(), ['gsc.clicks', 'gsc.ctr', 'gsc.impressions', 'gsc.position']);

  const completa = buildEvidence(
    alert({
      demand: { volume: 1_000_000, primaryQuery: 'constancia', source: 'AHREFS' },
      serp: { query: 'constancia', alegraRank: null, paaCount: 2, paaQuestions: ['a', 'b'], topDomains: ['sat.gob.mx'], costUsd: 0.002 },
      engagement: { sessions: 2220, engagedSessions: 1240, engagementRate: 0.56, source: 'GA4' },
    }),
  );
  const ids = completa.map((e) => e.id);
  assert.ok(ids.includes('dfs.volume'));
  assert.ok(ids.includes('serp.alegra_rank'));
  assert.ok(ids.includes('ga4.engaged_sessions'));
});

test('una afirmación sin evidencia se descarta antes de llegar a la persona', () => {
  const { brief, rejectedClaims } = validateBrief(
    {
      ...validBrief,
      causes: [
        { claim: 'válida', evidenceIds: ['gsc.ctr'] },
        { claim: 'inventada', evidenceIds: ['metric.que.no.existe'] },
        { claim: 'sin ids', evidenceIds: [] },
      ],
    },
    new Set(['gsc.ctr', 'gsc.position']),
  );
  assert.equal(brief!.causes.length, 1);
  assert.equal(brief!.causes[0]!.claim, 'válida');
  assert.equal(rejectedClaims.length, 2);
});

test('si ninguna afirmación se sostiene, el brief no se emite', () => {
  const r = validateBrief(
    { ...validBrief, causes: [{ claim: 'inventada', evidenceIds: ['nada'] }] },
    new Set(['gsc.ctr']),
  );
  assert.equal(r.brief, undefined);
  assert.match(r.errors.join(' '), /ninguna afirmación quedó respaldada/);
});

test('un recommendedType fuera del vocabulario se rechaza', () => {
  const r = validateBrief({ ...validBrief, recommendedType: 'PUBLICAR_YA' }, new Set(['gsc.ctr']));
  assert.equal(r.brief, undefined);
  assert.match(r.errors.join(' '), /recommendedType inválido/);
});

test('una etiqueta traducida se normaliza en vez de tumbar la corrida', () => {
  const casos: Array<[string, string]> = [
    ['INTERVENE', 'INTERVENIR'],
    ['optimizar', 'INTERVENIR'],
    ['create-with-asset', 'CREAR_CON_ACTIVO'],
    ['no action', 'DESCARTAR'],
    ['reparación técnica', 'TECHNICAL_REPAIR'],
  ];
  for (const [entrada, esperado] of casos) {
    const r = validateBrief({ ...validBrief, recommendedType: entrada }, new Set(['gsc.ctr']));
    assert.equal(r.brief?.recommendedType, esperado, `«${entrada}» debería ser ${esperado}`);
  }
});

test('el brief reintenta UNA vez si la etiqueta viene fuera del vocabulario', async () => {
  let llamadas = 0;
  const res = await generateBrief(cfg, alert(), market, async () => {
    llamadas += 1;
    return {
      ok: true,
      text: JSON.stringify({ ...validBrief, recommendedType: llamadas === 1 ? 'PUBLICAR_YA' : 'INTERVENIR' }),
      latencyMs: 1,
      usage: { promptTokens: 10, completionTokens: 20 },
    };
  });
  assert.equal(res.ok, true, res.error);
  assert.equal(llamadas, 2);
  assert.equal(res.brief!.recommendedType, 'INTERVENIR');
});

test('si la etiqueta sigue mal en el reintento, falla y no insiste más', async () => {
  let llamadas = 0;
  const res = await generateBrief(cfg, alert(), market, async () => {
    llamadas += 1;
    return { ok: true, text: JSON.stringify({ ...validBrief, recommendedType: 'PUBLICAR_YA' }), latencyMs: 1 };
  });
  assert.equal(res.ok, false);
  assert.equal(llamadas, 2);
  assert.match(res.error!, /recommendedType inválido/);
});

test('la confianza se acota entre 0 y 1', () => {
  const r = validateBrief({ ...validBrief, confidence: 9 }, new Set(['gsc.ctr']));
  assert.equal(r.brief!.confidence, 1);
});

test('el brief completo pasa la validación de punta a punta', async () => {
  const res = await generateBrief(cfg, alert(), market, fake(validBrief));
  assert.equal(res.ok, true);
  assert.equal(res.brief!.recommendedType, 'INTERVENIR');
  assert.ok(res.evidence.length >= 4);
});

test('si el modelo no devuelve JSON, falla en vez de inventar un brief', async () => {
  const res = await generateBrief(cfg, alert(), market, async () => ({
    ok: true, text: 'Aquí tienes el brief en prosa…', latencyMs: 1,
  }));
  assert.equal(res.ok, false);
  assert.match(res.error!, /no devolvió JSON válido/);
});

test('si el gateway falla, el error se propaga y no hay brief', async () => {
  const res = await generateBrief(cfg, alert(), market, async () => ({
    ok: false, text: '', latencyMs: 1, error: 'alias no encontrado', httpStatus: 404,
  }));
  assert.equal(res.ok, false);
  assert.match(res.error!, /alias no encontrado/);
});

test('acepta JSON envuelto en vallas de Markdown', async () => {
  const res = await generateBrief(cfg, alert(), market, async () => ({
    ok: true,
    text: '```json\n' + JSON.stringify(validBrief) + '\n```',
    latencyMs: 1,
  }));
  assert.equal(res.ok, true);
  assert.equal(res.brief!.causes.length, 1);
});

test('acepta JSON con texto alrededor', async () => {
  const res = await generateBrief(cfg, alert(), market, async () => ({
    ok: true,
    text: `Claro, aquí está:\n${JSON.stringify(validBrief)}\nEspero que sirva.`,
    latencyMs: 1,
  }));
  assert.equal(res.ok, true);
});

test('extractJson no inventa JSON donde no lo hay', () => {
  assert.equal(extractJson('no hay nada aquí'), null);
  assert.deepEqual(extractJson('{"a": 1}'), { a: 1 });
});
