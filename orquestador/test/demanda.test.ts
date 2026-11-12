import assert from 'node:assert/strict';
import { test } from 'node:test';

import { claveDeConsulta, huecosDeDemanda } from '../src/jobs/demanda.ts';

const t = (keyword: string, volume: number | null, difficulty: number | null) => ({ keyword, volume, difficulty });

test('solo pasan consultas con volumen, dificultad asumible y sin dueño', () => {
  const huecos = huecosDeDemanda(
    [
      t('como sacar el rfc por internet', 2_400, 12),
      t('rfc', 720_000, 6), // demasiado corta y cubierta
      t('consulta de saldo a favor', 900, 70), // demasiado difícil
      t('tramite sin volumen medido', 0, 10),
      t('otra cosa sin dificultad', 5_000, null), // sin dato no es «fácil»
    ],
    { cubierta: (q) => q === 'rfc' },
  );
  assert.deepEqual(huecos.map((h) => h.consulta), ['como sacar el rfc por internet']);
  assert.match(huecos[0]!.motivo, /2,400 búsquedas\/mes en Ahrefs \(dificultad 12\)/);
});

test('ordena por volumen y respeta el máximo', () => {
  const huecos = huecosDeDemanda(
    [t('uno de prueba', 500, 10), t('dos de prueba', 9_000, 10), t('tres de prueba', 3_000, 10)],
    { cubierta: () => false, max: 2 },
  );
  assert.deepEqual(huecos.map((h) => h.volumen), [9_000, 3_000]);
});

test('no repite lo ya trabajado ni la misma consulta con tildes distintas', () => {
  const huecos = huecosDeDemanda(
    [t('constancia de situación fiscal 2026', 1_200, 20), t('Constancia de situacion fiscal 2026', 1_200, 20)],
    { cubierta: () => false, descartadas: new Set(['constancia de situacion fiscal 2026']) },
  );
  assert.equal(huecos.length, 0);
});

test('una consulta cubierta por el blog no se propone', () => {
  const huecos = huecosDeDemanda([t('constancia de situacion fiscal sat', 44_000, 6)], {
    cubierta: (q) => q.includes('constancia'),
  });
  assert.equal(huecos.length, 0);
});

test('el umbral de volumen y dificultad se puede mover', () => {
  const terminos = [t('consulta exigente de prueba', 800, 60)];
  assert.equal(huecosDeDemanda(terminos, { cubierta: () => false }).length, 0);
  assert.equal(huecosDeDemanda(terminos, { cubierta: () => false, dificultadMaxima: 65, volumenMinimo: 700 }).length, 1);
});

test('la clave ignora tildes, mayúsculas y signos', () => {
  assert.equal(claveDeConsulta('¿Cómo SACAR el RIF?'), 'como sacar el rif');
});
