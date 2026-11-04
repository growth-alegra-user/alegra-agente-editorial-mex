import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autorizaTrabajo, ctrEsperado, decidir, elegirDelMercado, esIntocable, type Candidata } from '../src/jobs/decision.ts';

const c = (p: Partial<Candidata> = {}): Candidata => ({
  query: 'constancia de situacion fiscal',
  url: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/',
  evidencia: { clics: 300, impresiones: 10000, ctr: 0.03, posicion: 2 },
  ...p,
});

test('CTR esperado por posición', () => {
  assert.equal(ctrEsperado(2), 0.03);
  assert.equal(ctrEsperado(7), 0.02);
  assert.equal(ctrEsperado(15), 0.01);
  assert.equal(ctrEsperado(40), 0.005);
});

test('posición 1-3 con CTR sano: no se toca', () => {
  const d = decidir(c());
  assert.equal(d.accion, 'NO_ACTION');
  assert.match(d.motivo, /no se toca/);
  assert.equal(autorizaTrabajo(d), false);
});

test('posición 1 con CTR pésimo: solo title y meta', () => {
  const d = decidir(c({ evidencia: { clics: 10, impresiones: 10000, ctr: 0.001, posicion: 1 } }));
  assert.equal(d.accion, 'OPTIMIZAR_MINIMAL');
  assert.equal(d.alcance, 'MINIMAL');
  assert.match(d.motivo, /solo title y meta|title, meta/);
});

test('posición 8 con CTR bajo: MINIMAL; con CTR sano: no se toca', () => {
  const bajo = decidir(c({ evidencia: { clics: 100, impresiones: 10000, ctr: 0.01, posicion: 8 } }));
  assert.equal(bajo.accion, 'OPTIMIZAR_MINIMAL');
  const sano = decidir(c({ evidencia: { clics: 300, impresiones: 10000, ctr: 0.03, posicion: 8 } }));
  assert.equal(sano.accion, 'NO_ACTION');
});

test('posición 11-20 pide una sección; más de 20 pide rehacer', () => {
  assert.equal(decidir(c({ evidencia: { clics: 20, impresiones: 5000, ctr: 0.004, posicion: 15 } })).accion, 'OPTIMIZAR_SECTION');
  assert.equal(decidir(c({ evidencia: { clics: 5, impresiones: 5000, ctr: 0.001, posicion: 34 } })).accion, 'OPTIMIZAR_STRUCTURAL');
});

test('sin URL y sin canibalización: crear', () => {
  const d = decidir(c({ url: null, evidencia: null }));
  assert.equal(d.accion, 'CREAR');
  assert.equal(autorizaTrabajo(d), true);
});

test('canibalización se resuelve antes de crear', () => {
  const d = decidir(c({ url: null, evidencia: null, canibaliza: true }));
  assert.equal(d.accion, 'RESOLVER_CANIBALIZACION');
  assert.equal(autorizaTrabajo(d), false);
});

test('un error factual con fuente puede entrar incluso en zona intocable', () => {
  const d = decidir(c({ errorFactual: { fuente: 'https://www.sat.gob.mx/x', dato: 'la regla cambió en 2026', motivo: 'vigencia vencida' } }));
  assert.equal(d.accion, 'OPTIMIZAR_MINIMAL');
  assert.match(d.motivo, /error factual/);
});

test('URL sin datos page+query no se reescribe a ciegas', () => {
  const d = decidir(c({ evidencia: null }));
  assert.equal(d.accion, 'NO_ACTION');
  assert.match(d.motivo, /no hay datos/);
});

test('si la primera consulta está sana, baja a la siguiente', () => {
  const sano = c();
  const siguiente = c({
    query: 'certifica',
    url: 'https://blog.alegra.com/mexico/que-es-certifica/',
    evidencia: { clics: 4, impresiones: 14917, ctr: 0.0003, posicion: 9.5 },
  });
  const r = elegirDelMercado([sano, siguiente]);
  // Se ordena por clics recuperables: «certifica» tiene 14.917 impresiones con
  // CTR 0,03 %, así que va primero y la constancia sana ni se toca.
  assert.equal(r.decision.query, 'certifica');
  assert.equal(r.decision.accion, 'OPTIMIZAR_MINIMAL');
  assert.ok(r.decision.potencialClics > 200);
  assert.equal(r.descartadas.some((d) => d.query === 'constancia de situacion fiscal' && d.accion !== 'NO_ACTION'), false);
});

test('si todo el mercado está sano, el día se cierra en NO_ACTION con motivo', () => {
  const r = elegirDelMercado([c(), c({ query: 'otra', url: 'https://x/', evidencia: { clics: 9, impresiones: 100, ctr: 0.09, posicion: 1 } })]);
  assert.equal(r.decision.accion, 'NO_ACTION');
  assert.match(r.decision.motivo, /sanas o sin datos/);
  assert.equal(r.descartadas.length, 2);
});

test('el potencial de clics manda en el orden del mercado', () => {
  const mucho = c({ query: 'mucho', evidencia: { clics: 4, impresiones: 20000, ctr: 0.0002, posicion: 8 } });
  const poco = c({ query: 'poco', evidencia: { clics: 100, impresiones: 1000, ctr: 0.1, posicion: 5 } });
  const r = elegirDelMercado([poco, mucho]);
  assert.equal(r.decision.query, 'mucho');
  assert.ok(r.decision.potencialClics > 300);
});

test('la zona intocable es explícita', () => {
  assert.equal(esIntocable({ clics: 300, impresiones: 10000, ctr: 0.03, posicion: 1 }), true);
  assert.equal(esIntocable({ clics: 10, impresiones: 10000, ctr: 0.001, posicion: 1 }), false);
});

test('umbral: 100 clics recuperables al mes', () => {
  // 20.000 impresiones, 4 clics, posición 8 → 400 recuperables: entra
  const alto = decidir(c({ evidencia: { clics: 4, impresiones: 20000, ctr: 0.0002, posicion: 8 } }));
  assert.ok(alto.potencialClics >= 100);
  assert.equal(autorizaTrabajo(alto), true);

  // 5.000 impresiones, 90 clics, posición 9 → 10 recuperables: no compensa
  const bajo = decidir(c({ evidencia: { clics: 90, impresiones: 5000, ctr: 0.018, posicion: 9 } }));
  assert.ok(bajo.potencialClics < 100);
  assert.equal(autorizaTrabajo(bajo), false);
});

test('el mercado no elige trabajo que no compensa', () => {
  const r = elegirDelMercado([c({ query: 'migaja', evidencia: { clics: 90, impresiones: 5000, ctr: 0.018, posicion: 9 } })]);
  assert.equal(r.decision.accion, 'NO_ACTION');
});
