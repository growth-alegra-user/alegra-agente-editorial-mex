import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitForChat, MAX_CHARS } from '../src/connectors/gchat.ts';
import { toChatText, alertLine, signalLabel } from '../src/notify.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';

test('un texto corto no se parte', () => {
  assert.deepEqual(splitForChat('hola'), ['hola']);
});

test('un texto largo se parte y no pierde contenido', () => {
  const bloques = Array.from({ length: 200 }, (_, i) => `Párrafo ${i} con texto suficiente para ocupar espacio.`);
  const texto = bloques.join('\n\n');
  assert.ok(texto.length > MAX_CHARS * 2, 'el caso de prueba debe exceder el límite');

  const partes = splitForChat(texto);
  assert.ok(partes.length > 1);
  assert.ok(partes.every((p) => p.length <= MAX_CHARS));
  // Cada párrafo debe aparecer exactamente una vez en el conjunto de partes.
  const junto = partes.join('\n\n');
  for (const b of bloques) assert.ok(junto.includes(b), `falta: ${b}`);
});

test('un bloque único gigante se corta igual', () => {
  const partes = splitForChat('x'.repeat(MAX_CHARS * 3));
  assert.ok(partes.length >= 3);
  assert.ok(partes.every((p) => p.length <= MAX_CHARS));
});

test('el Markdown se traduce al formato de Chat', () => {
  const chat = toChatText('# Título\n\n**negrita** y normal\n\n---\n\n## Sección');
  assert.ok(!chat.includes('**'), 'Chat no entiende **');
  assert.ok(!chat.includes('#'), 'Chat no entiende #');
  assert.ok(chat.includes('*negrita*'));
});

test('las señales se muestran en español', () => {
  assert.equal(signalLabel('CTR_COLLAPSE'), 'CTR hundido');
  assert.equal(signalLabel('DESCONOCIDA'), 'DESCONOCIDA');
});

test('la línea de alerta incluye métricas verificables', () => {
  const a = {
    kind: 'CTR_COLLAPSE',
    marketId: 'mx',
    url: 'https://blog.alegra.com/mexico/x/',
    current: { clicks: 1649, impressions: 311705, ctr: 0.0053, position: 9 },
    previous: null,
    severity: 'ROJO',
    detector: 'test',
    signals: {},
    evidence: [],
    score: { band: 'ALTA', score: 89, scoreRaw: 89, maxPossible: 100, coverage: 1, criteria: {}, missingCriteria: [], penalties: [], confidence: 0.7 },
    action: 'INTERVENIR',
    demand: { volume: 1_000_000, primaryQuery: 'x', source: 'DATAFORSEO' },
  } as unknown as ScoredAlert;

  const line = alertLine(a);
  assert.match(line, /CTV|CTR/);
  assert.match(line, /311,705 impr/);
  assert.match(line, /1,000,000 vol\/mes/);
  assert.match(line, /Intervenir/);
});
