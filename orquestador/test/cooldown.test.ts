/**
 * Enfriamiento de 45 días por URL.
 *
 * Una intervención necesita tiempo para posicionar. Volver a tocar la misma
 * página antes de que Google la reindexe mide ruido y quema el trabajo anterior.
 * Y cuando el plazo pasa sin que el KPI se mueva, el caso no es «reintervenir»:
 * es auditar por qué no se movió.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG_POR_DEFECTO,
  ctrDePagina,
  ctrEsperado,
  evaluarUrl,
  motivoParaSaltar,
  pisablePorPotencial,
  type PerfilUrl,
} from '../src/jobs/seleccion.ts';

const HOY = new Date('2026-11-05T12:00:00Z');
const IE = 'https://blog.alegra.com/mexico/que-es-certifica/';

const hace = (dias: number): string => new Date(HOY.getTime() - dias * 86_400_000).toISOString();

const perfil = (p: Partial<PerfilUrl> = {}): PerfilUrl => ({
  url: IE,
  market: 'mx',
  programa: 'IE',
  tipo: 'ARTICLE',
  intencion: 'empresarial',
  // CTR de 0,03 % en posición 6: el caso real de la primera intervención.
  consultas: [{ query: 'que es certifica', clicks: 5, impressions: 14_626, ctr: 0.0003, position: 6.4 }],
  productoAlegra: false,
  ...p,
});

// El enfriamiento por defecto bajó a 15: con 45 sobre 45 de maduración cada
// página quedaba fuera del radar 90 días después de una sola edición.
const CFG_45 = { ...CONFIG_POR_DEFECTO, cooldownDias: 45, diasMaduracion: 45 };

test('el enfriamiento por defecto es de 15 días', () => {
  assert.equal(CONFIG_POR_DEFECTO.cooldownDias, 15);
  assert.equal(CONFIG_POR_DEFECTO.diasMaduracion, 21);
});

test('una URL intervenida hace 10 días espera 35 más', () => {
  const r = evaluarUrl(perfil(), HOY, CFG_45, new Map([[IE, hace(10)]]));
  assert.equal(r.estado, 'DEFERRED_BY_COOLDOWN');
  assert.equal(r.esperaDias, 35);
  assert.match(r.motivo, /se deja posicionar/);
});

test('el día 44 todavía espera; el 45 deja de esperar', () => {
  const uno = evaluarUrl(perfil(), HOY, CFG_45, new Map([[IE, hace(44)]]));
  assert.equal(uno.estado, 'DEFERRED_BY_COOLDOWN');
  assert.equal(uno.esperaDias, 1);

  const cuarentaYCinco = evaluarUrl(perfil(), HOY, CFG_45, new Map([[IE, hace(45)]]));
  assert.notEqual(cuarentaYCinco.estado, 'DEFERRED_BY_COOLDOWN');
});

test('a los 50 días sin clics, el caso es auditar y no reintervenir', () => {
  const r = evaluarUrl(perfil(), HOY, CONFIG_POR_DEFECTO, new Map([[IE, hace(50)]]));
  assert.equal(r.estado, 'AUDIT_REQUIRED');
  assert.match(r.motivo, /intervenida hace 50 días/);
  assert.match(r.motivo, /auditar página, SERP y snippet/);
});

test('si el CTR ya está donde corresponde, no se audita: la intervención sirvió', () => {
  // 3,3 % en posición 6: por encima de lo esperado para esa posición.
  const sano = perfil({ consultas: [{ query: 'que es certifica', clicks: 483, impressions: 14_626, ctr: 0.033, position: 6.4 }] });
  const r = evaluarUrl(sano, HOY, CONFIG_POR_DEFECTO, new Map([[IE, hace(60)]]));
  assert.notEqual(r.estado, 'AUDIT_REQUIRED');
  assert.doesNotMatch(r.motivo, /auditar página/);
});

test('con evidencia insuficiente no hay auditoría por rendimiento', () => {
  const poco = perfil({ consultas: [{ query: 'certifica', clicks: 0, impressions: 120, ctr: 0, position: 30 }] });
  const r = evaluarUrl(poco, HOY, CONFIG_POR_DEFECTO, new Map([[IE, hace(60)]]));
  assert.notEqual(r.estado, 'AUDIT_REQUIRED');
});

test('el CTR de la página suma sus consultas y pondera la posición', () => {
  const p = perfil({
    consultas: [
      { query: 'a', clicks: 10, impressions: 1_000, ctr: 0.01, position: 5 },
      { query: 'b', clicks: 0, impressions: 1_000, ctr: 0, position: 15 },
    ],
  });
  const m = ctrDePagina(p);
  assert.equal(m.impresiones, 2_000);
  assert.equal(m.clics, 10);
  assert.equal(m.ctr, 0.005);
  assert.equal(m.posicion, 10);
});

test('el umbral de auditoría es contextual a la posición', () => {
  assert.ok(ctrEsperado(6.4) > ctrEsperado(12));
});

// ── Descenso a la siguiente consulta ────────────────────────────────────────
// El fallo real del 5-nov: la corrida bajó a «contalink» (ya intervenida) y se
// detuvo en «ya existe y está hecho», con cero acción y cero gasto útil.

test('un candidato ya hecho no es una alternativa: se salta', () => {
  assert.equal(motivoParaSaltar({ yaHecha: true, esperaDias: null, repetir: false }), 'ya está hecho');
});

test('un candidato en enfriamiento no es una alternativa: dice cuánto falta', () => {
  assert.equal(motivoParaSaltar({ yaHecha: false, esperaDias: 35, repetir: false }), 'en enfriamiento (35 días)');
});

test('un candidato libre sí se puede usar', () => {
  assert.equal(motivoParaSaltar({ yaHecha: false, esperaDias: null, repetir: false }), null);
});

test('--repetir fuerza a trabajar sobre lo hecho', () => {
  assert.equal(motivoParaSaltar({ yaHecha: true, esperaDias: 10, repetir: true }), null);
});

test('el atajo por potencial no pisa un enfriamiento ni una auditoría', () => {
  assert.equal(pisablePorPotencial('NO_ACTION'), true);
  assert.equal(pisablePorPotencial('MAINTAIN'), true);
  for (const estado of ['DEFERRED_BY_COOLDOWN', 'AUDIT_REQUIRED', 'NEEDS_DATA', 'NEEDS_HUMAN_REVIEW'] as const) {
    assert.equal(pisablePorPotencial(estado), false, `${estado} no se puede pisar`);
  }
});
