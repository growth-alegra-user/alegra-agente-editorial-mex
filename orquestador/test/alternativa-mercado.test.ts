/**
 * Red de seguridad del mercado.
 *
 * Caso real (MX, 9-nov): el embudo eligió «rfc con homoclave», el selector la
 * declaró sana y la corrida terminó en NO_ACTION mientras
 * /constancia-de-situacion-fiscal acumulaba ~3.900 clics/mes recuperables (en
 * maduración ese día) y otras páginas con el snippet hundido seguían libres.
 * Una consulta ganadora sana no puede cerrar el mercado.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  CONFIG_POR_DEFECTO,
  mejorIntervencionDelMercado,
  potencialDePagina,
  type PerfilUrl,
} from '../src/jobs/seleccion.ts';

const HOY = new Date('2026-11-09T12:00:00Z');
const SANA = 'https://blog.alegra.com/mexico/que-es-la-homoclave-rfc/';
const ENFERMA = 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/';

const perfil = (url: string, o: Partial<PerfilUrl> = {}): PerfilUrl => ({
  url,
  market: 'mx',
  programa: 'IE',
  tipo: 'ARTICLE',
  intencion: 'empresarial',
  productoAlegra: true,
  diasVentana: 90,
  consultas: [
    { query: 'constancia de situacion fiscal', clicks: 44, impressions: 70_000, ctr: 0.0006, position: 9.6 },
  ],
  ...o,
});

const sana: PerfilUrl = perfil(SANA, {
  consultas: [{ query: 'rfc con homoclave', clicks: 2_400, impressions: 48_000, ctr: 0.05, position: 5.5 }],
});

test('si la consulta ganadora está sana, se trabaja la página que sí deja clics', () => {
  const d = mejorIntervencionDelMercado([sana, perfil(ENFERMA)], HOY, CONFIG_POR_DEFECTO);
  assert.ok(d, 'debe devolver una intervención');
  assert.equal(d!.url, ENFERMA);
  assert.equal(d!.estado, 'UPDATE_CANDIDATE');
  assert.equal(d!.hipotesis?.consulta, 'constancia de situacion fiscal', 'la consulta es la de SU página');
  assert.match(d!.hipotesis!.cambioMinimo, /title/);
});

test('el potencial se expresa al mes aunque la ventana sea de 90 días', () => {
  const p = perfil(ENFERMA);
  // (70.000 × 3,5 % − 44) × 28/90 ≈ 748
  const pot = potencialDePagina(p);
  assert.ok(pot > 700 && pot < 800, `potencial: ${pot}`);
});

test('una página en enfriamiento no es una alternativa', () => {
  const hace3 = new Date(HOY.getTime() - 3 * 86_400_000).toISOString();
  const d = mejorIntervencionDelMercado(
    [sana, perfil(ENFERMA)],
    HOY,
    CONFIG_POR_DEFECTO,
    new Map([[ENFERMA, hace3]]),
  );
  assert.equal(d, null, 'no se reinterviene lo que se acaba de tocar');
});

test('la clave con barra final también cuenta como enfriamiento', () => {
  const hace3 = new Date(HOY.getTime() - 3 * 86_400_000).toISOString();
  const d = mejorIntervencionDelMercado(
    [sana, perfil(ENFERMA)],
    HOY,
    CONFIG_POR_DEFECTO,
    new Map([[ENFERMA.replace(/\/$/, ''), hace3]]),
  );
  assert.equal(d, null);
});

test('sin potencial suficiente no se gasta: el caso pasa a auditoría', () => {
  const chica = perfil('https://blog.alegra.com/mexico/poca/', {
    consultas: [{ query: 'poca', clicks: 1, impressions: 600, ctr: 0.0016, position: 9.6 }],
  });
  assert.ok(potencialDePagina(chica) < 100);
  assert.equal(mejorIntervencionDelMercado([sana, chica], HOY, CONFIG_POR_DEFECTO), null);
});

test('respeta las páginas que ya pasaron la etapa 1 (elegibles)', () => {
  const otra = 'https://blog.alegra.com/mexico/que-es-el-rfc-en-mexico/';
  const mayor = perfil(otra, {
    consultas: [{ query: 'rfc', clicks: 20, impressions: 120_000, ctr: 0.00017, position: 9.5 }],
  });
  const porSelector = mejorIntervencionDelMercado([sana, mayor, perfil(ENFERMA)], HOY, CONFIG_POR_DEFECTO);
  assert.equal(porSelector!.url, mayor.url, 'sin filtro gana el que más clics deja');
  const acotado = mejorIntervencionDelMercado(
    [sana, mayor, perfil(ENFERMA)],
    HOY,
    CONFIG_POR_DEFECTO,
    new Map(),
    new Set([ENFERMA]),
  );
  assert.equal(acotado!.url, ENFERMA, 'con filtro, la etapa 1 manda');
});

test('un mercado sin páginas no inventa trabajo', () => {
  assert.equal(mejorIntervencionDelMercado([], HOY, CONFIG_POR_DEFECTO), null);
});
