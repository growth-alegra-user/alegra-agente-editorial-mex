import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  jobId, loadState, saveState, createJob, touch, isTerminal, isCompleted, summary, pending, type State,
} from '../src/jobs/store.ts';
import { tokens, overlapRatio, checkCoverage, decideFromCoverage } from '../src/jobs/coverage.ts';
import { matchSources, loadCatalog } from '../src/jobs/research.ts';

test('el glosario no cuenta como cobertura: si solo hay ficha, el tema es hueco', () => {
  const r = checkCoverage({
    query: 'libro diario',
    marketHost: 'blog.alegra.com',
    marketPath: '/venezuela',
    inventory: [
      {
        url: 'https://blog.alegra.com/venezuela/glosario/libro-diario-de-contabilidad/',
        slug: 'libro-diario-de-contabilidad',
        title: 'libro diario de contabilidad',
        type: 'glosario',
      },
    ],
    serpItems: [],
  });
  assert.notEqual(r.verdict, 'CUBIERTA', 'una ficha de glosario no resuelve la consulta');
  assert.equal(r.candidates.length, 0);

  // Y con un artículo de verdad, sí cubre.
  const conArticulo = checkCoverage({
    query: 'libro diario',
    marketHost: 'blog.alegra.com',
    marketPath: '/venezuela',
    inventory: [
      { url: 'https://blog.alegra.com/venezuela/libro-diario/', slug: 'libro-diario', title: 'libro diario', type: 'posts' },
    ],
    serpItems: [],
  });
  assert.equal(conArticulo.verdict, 'CUBIERTA');
});

test('jobId es determinista y normaliza tildes y símbolos', () => {
  assert.equal(jobId('mx', 'nuevo', 'Tabla de Retención en la Fuente'), 'mx::nuevo::tabla-de-retencion-en-la-fuente');
  assert.equal(jobId('mx', 'nuevo', '  ¿Qué es el IVA?  '), 'mx::nuevo::que-es-el-iva');
  // Repetir la misma consulta no puede generar dos identificadores.
  assert.equal(jobId('co', 'intervencion', 'uvt 2026'), jobId('co', 'intervencion', 'UVT 2026'));
});

test('el estado sobrevive a guardar y cargar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'estado-'));
  const path = join(dir, 'trabajos.json');

  const s: State = loadState(path);
  const job = touch(createJob('mx', 'nuevo', 'uvt 2026'), 'decidido', {
    status: 'hecho',
    decision: 'DESCARTAR',
    reason: 'volumen bajo',
  });
  s.jobs[job.id] = job;
  saveState(path, s);

  const leido = loadState(path);
  assert.equal(leido.jobs[job.id]?.status, 'hecho');
  assert.equal(leido.jobs[job.id]?.decision, 'DESCARTAR');
  assert.ok(JSON.parse(readFileSync(path, 'utf8')).updatedAt);
});

test('estado corrupto no rompe la corrida', () => {
  const dir = mkdtempSync(join(tmpdir(), 'estado-'));
  const path = join(dir, 'trabajos.json');
  saveState(path, { version: 1, updatedAt: '', jobs: {} });
  // Un archivo ilegible se trata como estado vacío, no como excepción.
  const s = loadState(join(dir, 'no-existe.json'));
  assert.deepEqual(s.jobs, {});
});

test('un fallo no es terminal-completado', () => {
  assert.equal(isTerminal('hecho'), true);
  assert.equal(isTerminal('fallido'), true);
  assert.equal(isTerminal('en_curso'), false);
  assert.equal(isTerminal('pendiente'), false);

  // ...pero solo `hecho` y `omitido` cierran el trabajo: un fallo se reintenta.
  assert.equal(isCompleted('hecho'), true);
  assert.equal(isCompleted('omitido'), true);
  assert.equal(isCompleted('fallido'), false);
  assert.equal(isCompleted('necesita_datos'), false);
  assert.equal(isCompleted('en_curso'), false);

  const s: State = { version: 1, updatedAt: '', jobs: {} };
  const ok = touch(createJob('mx', 'nuevo', 'a'), 'x', { status: 'hecho' });
  const mal = touch(createJob('mx', 'nuevo', 'b'), 'x', { status: 'fallido', error: 'HTTP 503' });
  s.jobs[ok.id] = ok;
  s.jobs[mal.id] = mal;

  const r = summary(s);
  assert.equal(r.hecho, 1);
  assert.equal(r.fallido, 1);
  assert.equal(pending(s).length, 0);
});

test('los números sueltos no identifican un tema', () => {
  assert.deepEqual(tokens('uvt 2026'), ['uvt']);
  // Antes, "uvt 2026" empataba con un artículo de Black Friday por el "2026".
  assert.equal(overlapRatio('uvt 2026', 'black friday 2026 mexico'), 0);
});

test('cobertura: una URL del mercado en el SERP manda', () => {
  const r = checkCoverage({
    query: 'constancia de situacion fiscal',
    marketHost: 'blog.alegra.com',
    marketPath: '/mexico',
    inventory: [
      { url: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', slug: 'constancia-de-situacion-fiscal', title: 'constancia de situacion fiscal' },
    ],
    serpItems: [
      { url: 'https://www.sat.gob.mx/x', rank: 1 },
      { url: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', rank: 4 },
    ],
  });
  assert.equal(r.verdict, 'CUBIERTA');
  assert.equal(r.best?.serpRank, 4);
});

test('cobertura: el SERP de otro mercado no cuenta', () => {
  const r = checkCoverage({
    query: 'uvt 2026',
    marketHost: 'blog.alegra.com',
    marketPath: '/mexico',
    inventory: [],
    serpItems: [{ url: 'https://blog.alegra.com/colombia/uvt-2026/', rank: 2 }],
  });
  assert.equal(r.verdict, 'SIN_COBERTURA');
});

test('cobertura parcial obliga a investigar antes de crear', () => {
  const r = checkCoverage({
    query: 'declaracion de renta personas fisicas 2026',
    marketHost: 'blog.alegra.com',
    marketPath: '/mexico',
    inventory: [
      { url: 'https://blog.alegra.com/mexico/declaracion-de-renta/', slug: 'declaracion-de-renta', title: 'declaracion de renta' },
    ],
    serpItems: [],
  });
  assert.equal(r.verdict, 'PARCIAL');
  const d = decideFromCoverage(r, { volume: 9000, minVolume: 500 });
  assert.equal(d.decision, 'INVESTIGAR');
});

test('sin cobertura y con volumen se propone crear', () => {
  const r = checkCoverage({
    query: 'recargos por pago tardio sat',
    marketHost: 'blog.alegra.com',
    marketPath: '/mexico',
    inventory: [],
    serpItems: [],
  });
  assert.equal(r.verdict, 'SIN_COBERTURA');
  const d = decideFromCoverage(r, { volume: 3200, minVolume: 500 });
  assert.equal(d.decision, 'CREAR_CON_ACTIVO');
  assert.match(d.reason, /3,200|3200/);
});

test('sin cobertura y sin volumen no se decide', () => {
  const r = checkCoverage({
    query: 'tema raro',
    marketHost: 'blog.alegra.com',
    marketPath: '/mexico',
    inventory: [],
    serpItems: [],
  });
  assert.equal(decideFromCoverage(r, { volume: null, minVolume: 500 }).decision, 'NECESITA_DATOS');
});

test('el catálogo de fuentes oficiales de México carga y empareja', () => {
  const cat = loadCatalog('config/official-sources', 'mx');
  assert.ok(cat.length >= 3);
  const m = matchSources(cat, 'constancia de situacion fiscal');
  assert.ok(m.some((s) => s.institution.includes('Administración Tributaria')));
  assert.deepEqual(loadCatalog('config/official-sources', 'zz'), []);
});
