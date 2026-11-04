/**
 * Integración del selector con el ciclo (bloque 3).
 * 18 pruebas sin red, sin modelo y sin publicación.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { normalizarUrl } from '../src/core/urls.ts';
import { clasificarIntencion, construirPerfiles, marcarCanibalizacion } from '../src/jobs/atribucion.ts';
import { CONFIG_POR_DEFECTO, elegirTrabajoDelDia, evaluarUrl, type PerfilUrl } from '../src/jobs/seleccion.ts';
import { efectoDe, esHuecoReal, TOKENS_ARTICULO, TOKENS_BRIEF } from '../src/pipeline/decidir.ts';

const HOY = new Date('2026-11-04T12:00:00Z');
const hace = (d: number): string => new Date(HOY.getTime() - d * 86_400_000).toISOString();
const HOST = 'blog.alegra.com';
const BASE = '/mexico/';

const fila = (page: string, query: string, p: Partial<{ clicks: number; impressions: number; ctr: number; position: number }> = {}) => ({
  page,
  query,
  clicks: p.clicks ?? 10,
  impressions: p.impressions ?? 2_000,
  ctr: p.ctr ?? 0.005,
  position: p.position ?? 8,
});

const perfilesDe = (actual: ReturnType<typeof fila>[], previa: ReturnType<typeof fila>[] = [], inventario: Array<{ url: string; modified?: string; type?: string }> = []) =>
  construirPerfiles({ actual, previa, marketId: 'mx', basePath: BASE, host: HOST, inventario });

const perfil = (p: Partial<PerfilUrl> = {}): PerfilUrl => ({
  url: 'https://blog.alegra.com/mexico/certifica',
  market: 'mx',
  programa: 'IE',
  tipo: 'ARTICLE',
  intencion: 'empresarial',
  consultas: [{ query: 'certifica', clicks: 5, impressions: 800, ctr: 0.006, position: 9 }],
  productoAlegra: true,
  ...p,
});

test('1. una consulta con métricas pero sin relación con la URL no se le atribuye', () => {
  const perfiles = perfilesDe([fila('https://blog.alegra.com/mexico/otra/', 'certifica', { impressions: 5_000 })]);
  const certifica = perfiles.find((p) => p.url.includes('certifica'));
  assert.equal(certifica, undefined, 'la URL sin filas propias no puede heredar métricas ajenas');
});

test('2. una URL nueva sin datos queda en NEEDS_DATA', () => {
  const p = perfil({ url: 'https://blog.alegra.com/mexico/recien-publicada', consultas: [] });
  assert.equal(evaluarUrl(p, HOY).estado, 'NEEDS_DATA');
});

test('3. el fragmento interno y la URL base son la misma página', () => {
  const perfiles = perfilesDe([
    fila('https://blog.alegra.com/mexico/guia/', 'guia fiscal', { impressions: 1_200 }),
    fila('https://blog.alegra.com/mexico/guia/#Requisitos', 'requisitos guia', { impressions: 800 }),
  ]);
  assert.equal(perfiles.length, 1);
  assert.equal(perfiles[0]?.consultas.length, 2);
});

test('4. los UTM no crean una página distinta', () => {
  const perfiles = perfilesDe([
    fila('https://blog.alegra.com/mexico/guia/?utm_source=chat&utm_medium=social', 'guia fiscal'),
    fila('https://blog.alegra.com/mexico/guia/', 'guia fiscal'),
  ]);
  assert.equal(perfiles.length, 1);
  assert.equal(normalizarUrl('https://BLOG.alegra.com/mexico/guia/?utm_campaign=x#top'), 'https://blog.alegra.com/mexico/guia');
});

test('5. la canibalización bloquea la generación', () => {
  const perfiles = marcarCanibalizacion(
    perfilesDe([
      fila('https://blog.alegra.com/mexico/a/', 'constancia fiscal', { clicks: 40, impressions: 3_000 }),
      fila('https://blog.alegra.com/mexico/b/', 'constancia fiscal', { clicks: 30, impressions: 2_500 }),
    ]),
  );
  const a = perfiles.find((p) => p.url.endsWith('/a'));
  assert.equal(a?.canibalizacion, 'PENDIENTE');
  const decision = evaluarUrl({ ...a!, tipo: 'ARTICLE' }, HOY);
  assert.equal(decision.estado, 'AUDIT_REQUIRED');
  assert.equal(efectoDe(decision).puedeArticulo, false);
});

test('6. AUDIT_REQUIRED no genera artículo', () => {
  const e = efectoDe({ estado: 'AUDIT_REQUIRED', motivo: 'x' });
  assert.equal(e.puedeArticulo, false);
  assert.equal(e.tokensEstimados, 0);
});

test('7. MAINTAIN no genera artículo', () => {
  assert.equal(efectoDe({ estado: 'MAINTAIN', motivo: 'x' }).puedeArticulo, false);
});

test('8. NO_ACTION consume cero tokens', () => {
  const e = efectoDe({ estado: 'NO_ACTION', motivo: 'x' });
  assert.equal(e.tokensEstimados, 0);
  assert.equal(e.puedeBrief, false);
});

test('9. NEEDS_DATA no genera artículo y dice qué falta', () => {
  const e = efectoDe({ estado: 'NEEDS_DATA', motivo: 'sin datos' });
  assert.equal(e.puedeArticulo, false);
  assert.ok(e.datosFaltantes.length > 0);
});

test('10. NEEDS_HUMAN_REVIEW no genera artículo', () => {
  assert.equal(efectoDe({ estado: 'NEEDS_HUMAN_REVIEW', motivo: 'x' }).puedeArticulo, false);
});

test('11. el cooldown bloquea la intervención', () => {
  const url = 'https://blog.alegra.com/mexico/certifica';
  const d = evaluarUrl(perfil(), HOY, CONFIG_POR_DEFECTO, new Map([[url, hace(4)]]));
  assert.equal(d.estado, 'DEFERRED_BY_COOLDOWN');
  assert.equal(efectoDe(d).puedeBrief, false);
});

test('12. la medición pendiente bloquea la repetición', () => {
  const d = evaluarUrl(perfil({ medicionPendiente: true }), HOY);
  assert.equal(d.estado, 'DEFERRED_BY_COOLDOWN');
});

test('13. UPDATE_CANDIDATE solo autoriza el brief de su intervención', () => {
  const d = evaluarUrl(
    perfil({
      override: {
        tipo: 'VERIFIED_ACCURACY_RISK',
        fuenteOficial: 'https://www.sat.gob.mx/x',
        datoIncorrecto: 'la unidad tributaria cambió',
        cambioRequerido: 'actualizar el valor',
        confianza: 'alta',
        aprobacionNecesaria: true,
      },
    }),
    HOY,
  );
  assert.equal(d.estado, 'UPDATE_CANDIDATE');
  const e = efectoDe(d);
  assert.equal(e.puedeBrief, true);
  assert.match(e.accion, /brief de intervención/);
  assert.equal(e.tokensEstimados, TOKENS_BRIEF + TOKENS_ARTICULO);
});

test('14. CREATE_CANDIDATE solo aparece con hueco demostrado', () => {
  const sinCobertura = perfilesDe([fila('https://blog.alegra.com/mexico/otra-cosa/', 'consulta de rfc', { impressions: 9_000 })]);
  assert.equal(esHuecoReal('consulta de rfc', sinCobertura).hueco, true);

  const conCobertura = perfilesDe([
    fila('https://blog.alegra.com/mexico/consulta-de-rfc/', 'consulta de rfc', { impressions: 9_000 }),
  ]);
  const r = esHuecoReal('consulta de rfc', conCobertura);
  assert.equal(r.hueco, false);
  assert.match(r.motivo, /ya tiene una URL/);

  // Demanda insuficiente: tampoco hay hueco.
  assert.equal(esHuecoReal('tema sin demanda', []).hueco, false);
});

test('15. un estado desconocido falla de forma segura', () => {
  assert.throws(() => efectoDe({ estado: 'INVENTADO' as never, motivo: 'x' }), /estado de selección desconocido/);
});

test('16. ninguna URL de SAD llega a una acción', () => {
  const perfiles = perfilesDe([
    fila('https://siemprealdia.co/mexico/derecho-laboral/horas-extra/', 'horas extra', { impressions: 4_000 }),
    fila('https://blog.alegra.com/mexico/horas-extra/', 'horas extra', { impressions: 700 }),
  ]);
  assert.equal(perfiles.every((p) => p.programa === 'IE'), true);
  assert.equal(perfiles.some((p) => p.url.includes('siemprealdia')), false);
});

test('17. cada mercado carga solo su configuración', () => {
  const perfiles = perfilesDe([
    fila('https://blog.alegra.com/mexico/a/', 'factura mexico'),
    fila('https://blog.alegra.com/panama/b/', 'factura panama'),
  ]);
  assert.equal(perfiles.length, 1);
  assert.equal(perfiles[0]?.url.includes('/mexico/'), true);
});

test('18. el selector decide antes de cualquier llamada al modelo', () => {
  const sinAccion = elegirTrabajoDelDia([perfil({ consultas: [{ query: 'x', clicks: 0, impressions: 20, ctr: 0, position: 40 }] })], HOY);
  const e = efectoDe(sinAccion);
  assert.equal(e.tokensEstimados, 0);
  assert.equal(e.puedeBrief, false);

  const conAccion = efectoDe(
    elegirTrabajoDelDia(
      [
        perfil({
          override: {
            tipo: 'VERIFIED_ACCURACY_RISK',
            fuenteOficial: 'https://www.sat.gob.mx/x',
            datoIncorrecto: 'dato vencido',
            cambioRequerido: 'actualizarlo',
            confianza: 'alta',
            aprobacionNecesaria: true,
          },
        }),
      ],
      HOY,
    ),
  );
  assert.ok(conAccion.tokensEstimados > 0);
});
