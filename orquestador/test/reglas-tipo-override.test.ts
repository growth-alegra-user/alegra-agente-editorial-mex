/**
 * Reglas de exactitud, hipótesis y tipo de contenido.
 * 15 pruebas nuevas, sin red y sin modelo.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG_POR_DEFECTO, construirHipotesis, evaluarUrl, type PerfilUrl } from '../src/jobs/seleccion.ts';
import { clasificarTipoContenido, esElegibleEditorial } from '../src/jobs/tipoContenido.ts';
import { efectoDe } from '../src/pipeline/decidir.ts';

const HOY = new Date('2026-11-04T12:00:00Z');
const hace = (d: number): string => new Date(HOY.getTime() - d * 86_400_000).toISOString();

const perfil = (p: Partial<PerfilUrl> = {}): PerfilUrl => ({
  url: 'https://blog.alegra.com/mexico/estatus-de-declaracion-anual',
  market: 'mx',
  programa: 'IE',
  tipo: 'ARTICLE',
  intencion: 'empresarial',
  productoAlegra: true,
  consultas: [{ query: 'estatus de declaracion anual', clicks: 40, impressions: 6_000, ctr: 0.0066, position: 8 }],
  ...p,
});

/** Perfil con caída material: 120 → 40 clics y posición 4 → 8. */
const conCaida = (p: Partial<PerfilUrl> = {}): PerfilUrl =>
  perfil({
    consultas: [
      {
        query: 'estatus de declaracion anual',
        clicks: 40,
        impressions: 6_000,
        ctr: 0.0066,
        position: 8,
        prevClicks: 120,
        prevImpressions: 7_500,
        prevPosition: 4,
      },
    ],
    ...p,
  });

const override = {
  tipo: 'VERIFIED_ACCURACY_RISK' as const,
  fuenteOficial: 'https://www.sat.gob.mx/publicaciones/',
  datoIncorrecto: 'la fecha límite publicada ya venció',
  cambioRequerido: 'actualizar la fecha límite y el enlace a la fuente oficial',
  confianza: 'alta' as const,
  aprobacionNecesaria: true,
};

test('1. caída material con 55 puntos queda en AUDIT_REQUIRED', () => {
  const r = evaluarUrl(conCaida(), HOY);
  assert.equal(r.estado, 'AUDIT_REQUIRED');
  assert.equal(r.hipotesis, undefined);
});

test('2. caída material con 70 puntos también queda en AUDIT_REQUIRED', () => {
  const cfg = { ...CONFIG_POR_DEFECTO, umbralMantener: 40 };
  const r = evaluarUrl(conCaida({ leads: 3, cluster: true }), HOY, cfg);
  assert.ok((r.puntuacion?.total ?? 0) >= 60);
  assert.equal(r.estado, 'AUDIT_REQUIRED');
});

test('3. caída con 75 puntos y hipótesis concreta pasa a UPDATE_CANDIDATE', () => {
  // La caída por sí sola no da hipótesis: se crea con override de exactitud.
  const r = evaluarUrl(conCaida({ override, leads: 3, cluster: true }), HOY);
  assert.ok((r.puntuacion?.total ?? 0) >= 40);
  assert.equal(r.estado, 'UPDATE_CANDIDATE');
  assert.match(r.hipotesis?.problema ?? '', /dato incorrecto o vencido/);
});

test('4. un error normativo confirmado puede activar el override', () => {
  const r = evaluarUrl(perfil({ override }), HOY);
  assert.equal(r.estado, 'UPDATE_CANDIDATE');
  assert.match(r.motivo, /utilidad|exactitud/);
});

test('5. el override sin fuente oficial se rechaza', () => {
  const sinFuente = { ...override, fuenteOficial: '  ' };
  const r = evaluarUrl(perfil({ override: sinFuente }), HOY);
  assert.equal((r.hipotesis?.problema ?? '').includes('dato incorrecto'), false, 'sin fuente no hay override');
  assert.equal((r.motivo ?? '').includes('exactitud'), false);
  const h = construirHipotesis(perfil({ override: sinFuente }));
  assert.equal((h?.problema ?? '').includes('dato incorrecto'), false, 'sin fuente no hay override');
});

test('6. la hipótesis «reforzar la respuesta» se rechaza', () => {
  const h = construirHipotesis(perfil({ consultas: [
    { query: 'estatus de declaracion anual', clicks: 200, impressions: 4_000, ctr: 0.05, position: 3 },
  ] }));
  assert.equal(h, null, 'sin señal concreta no hay hipótesis');
});

test('7. «mejorar el enlazado» sin evidencia se rechaza', () => {
  const h = construirHipotesis(conCaida());
  assert.equal(h, null, 'una caída sin revisión de página no autoriza un cambio concreto');
});

test('8. ARTICLE puede entrar al ciclo editorial', () => {
  assert.equal(esElegibleEditorial('ARTICLE'), true);
  const r = evaluarUrl(perfil({ override }), HOY);
  assert.equal(r.estado, 'UPDATE_CANDIDATE');
});

test('9. una pagina TOOL se interviene como articulo (decision editorial 6-nov)', () => {
  // «facturador gratuito» es una pagina de herramienta, pero su titulo y su meta
  // deciden el CTR igual que en un post: entra al ciclo.
  const r = evaluarUrl(perfil({ tipo: 'TOOL' }), HOY);
  assert.notEqual(r.estado, 'TOOL_AUDIT_REQUIRED');
});

test('10. CALCULATOR no entra al generador de artículos', () => {
  const r = evaluarUrl(perfil({ tipo: 'CALCULATOR' }), HOY);
  assert.equal(r.estado, 'TOOL_AUDIT_REQUIRED');
  assert.equal(efectoDe(r).puedeBrief, false);
});

test('11. LANDING_PAGE requiere revisión', () => {
  assert.equal(evaluarUrl(perfil({ tipo: 'LANDING_PAGE' }), HOY).estado, 'NEEDS_HUMAN_REVIEW');
});

test('12. CATEGORY_ARCHIVE, HOME y MEDIA terminan sin acción', () => {
  for (const tipo of ['CATEGORY_ARCHIVE', 'HOME', 'MEDIA'] as const) {
    const r = evaluarUrl(perfil({ tipo }), HOY);
    assert.equal(r.estado, 'NO_ACTION', tipo);
    assert.equal(efectoDe(r).tokensEstimados, 0);
  }
});

test('13. UNKNOWN no genera contenido', () => {
  const r = evaluarUrl(perfil({ tipo: 'UNKNOWN' }), HOY);
  assert.equal(r.estado, 'NEEDS_HUMAN_REVIEW');
  assert.equal(efectoDe(r).puedeArticulo, false);
});

test('14. facturador-gratuito-dgi se clasifica fuera del ciclo de artículos', () => {
  const tipo = clasificarTipoContenido({
    url: 'https://blog.alegra.com/panama/facturador-gratuito-dgi',
    wpType: 'descargables',
    basePath: '/panama/',
  });
  assert.equal(tipo, 'TOOL');
  assert.equal(esElegibleEditorial(tipo), false);

  const porRuta = clasificarTipoContenido({ url: 'https://blog.alegra.com/panama/herramientas/facturador/', basePath: '/panama/' });
  assert.equal(porRuta, 'TOOL');

  const calculadora = clasificarTipoContenido({ url: 'https://blog.alegra.com/mexico/calculadora-de-isr/', basePath: '/mexico/' });
  assert.equal(calculadora, 'CALCULATOR');
});

test('15. el selector no produce publicación como efecto directo', () => {
  const r = evaluarUrl(perfil({ override }), HOY);
  const e = efectoDe(r);
  assert.equal(e.estado, 'UPDATE_CANDIDATE');
  assert.equal(e.puedePublicar, false, 'publicar depende de la validación, no del selector');
});
