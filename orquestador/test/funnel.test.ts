import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyFunnel, bucketOf, currentMix, mixDeficit, applyMixPriority, MIX_TARGET,
} from '../src/drafts/funnel.ts';

test('una consulta informativa es TOFU', () => {
  assert.equal(classifyFunnel('que es el iva').funnel, 'TOFU');
  assert.equal(classifyFunnel('para que sirve la constancia de situacion fiscal').funnel, 'TOFU');
});

test('una consulta de procedimiento es MOFU', () => {
  assert.equal(classifyFunnel('como sacar la constancia de situacion fiscal').funnel, 'MOFU');
  assert.equal(classifyFunnel('requisitos para facturar').funnel, 'MOFU');
});

test('una consulta de compra o comparación es BOFU', () => {
  assert.equal(classifyFunnel('mejor software de facturacion').funnel, 'BOFU');
  assert.equal(classifyFunnel('alegra vs contabilidad en excel').funnel, 'BOFU');
});

test('BOFU gana sobre MOFU cuando hay señales de las dos', () => {
  // «cuánto cuesta» (BOFU) pesa más que «cómo» (MOFU): está decidiendo compra.
  assert.equal(classifyFunnel('como saber cuanto cuesta un contador').funnel, 'BOFU');
});

test('con herramienta real la casilla es lead magnet; sin ella, manda el funnel', () => {
  assert.equal(bucketOf('MOFU', true), 'leadmagnet');
  assert.equal(bucketOf('TOFU', false), 'tofu');
  assert.equal(bucketOf('MOFU', false), 'mofu');
  assert.equal(bucketOf('BOFU', false), 'mofu');
});

test('la mezcla se calcula sobre lo producido', () => {
  const m = currentMix(['tofu', 'tofu', 'mofu', 'mofu', 'leadmagnet']);
  assert.equal(m.tofu.count, 2);
  assert.equal(m.mofu.count, 2);
  assert.equal(m.leadmagnet.count, 1);
  assert.ok(Math.abs(m.tofu.share - 0.4) < 0.001);
});

test('sin historial suficiente no se empuja ninguna casilla', () => {
  const d = mixDeficit(currentMix(['tofu']));
  assert.deepEqual(d, [], 'sin datos no hay preferencia que aplicar');
});

test('si se produce solo TOFU, el déficit apunta a lo que falta', () => {
  const m = currentMix(['tofu', 'tofu', 'tofu', 'tofu', 'tofu', 'mofu']);
  const d = mixDeficit(m);
  const buckets = d.map((x) => x.bucket);
  assert.ok(buckets.includes('leadmagnet'));
  assert.ok(!buckets.includes('tofu'), 'tofu ya está por encima del objetivo');
});

test('la casilla que va corta recibe empujón, sin veto a las demás', () => {
  const items = [
    { funnel: 'TOFU' as const, mixedTool: false, prioridad: 100 },
    { funnel: 'MOFU' as const, mixedTool: true, prioridad: 90 },
  ];
  const deficit = [{ bucket: 'leadmagnet' as const, faltan: 0.2 }, { bucket: 'mofu' as const, faltan: 0.1 }];
  const r = applyMixPriority(items, deficit);
  const lead = r.find((x) => x.bucket === 'leadmagnet')!;
  const tofu = r.find((x) => x.bucket === 'tofu')!;
  assert.ok(lead.prioridadAjustada > 90, 'el lead magnet debe subir');
  assert.equal(tofu.prioridadAjustada, 100, 'TOFU no pierde puntos, solo no gana');
  assert.ok(MIX_TARGET.tofu + MIX_TARGET.mofu + MIX_TARGET.leadmagnet > 0.99);
});
