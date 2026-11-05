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

import { CONFIG_POR_DEFECTO, ctrDePagina, ctrEsperado, evaluarUrl, type PerfilUrl } from '../src/jobs/seleccion.ts';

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

test('el enfriamiento por defecto es de 45 días', () => {
  assert.equal(CONFIG_POR_DEFECTO.cooldownDias, 45);
});

test('una URL intervenida hace 10 días espera 35 más', () => {
  const r = evaluarUrl(perfil(), HOY, CONFIG_POR_DEFECTO, new Map([[IE, hace(10)]]));
  assert.equal(r.estado, 'DEFERRED_BY_COOLDOWN');
  assert.equal(r.esperaDias, 35);
  assert.match(r.motivo, /se deja posicionar/);
});

test('el día 44 todavía espera; el 45 deja de esperar', () => {
  const uno = evaluarUrl(perfil(), HOY, CONFIG_POR_DEFECTO, new Map([[IE, hace(44)]]));
  assert.equal(uno.estado, 'DEFERRED_BY_COOLDOWN');
  assert.equal(uno.esperaDias, 1);

  const cuarentaYCinco = evaluarUrl(perfil(), HOY, CONFIG_POR_DEFECTO, new Map([[IE, hace(45)]]));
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
