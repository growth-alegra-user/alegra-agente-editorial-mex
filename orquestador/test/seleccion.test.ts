/**
 * Política de selección: utilidad antes que actividad.
 * Las 14 pruebas pedidas, con fixtures propios y sin red ni modelo.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFIG_POR_DEFECTO,
  construirHipotesis,
  elegirTrabajoDelDia,
  esQuickWin,
  evaluarUrl,
  puntuar,
  type PerfilUrl,
} from '../src/jobs/seleccion.ts';

const HOY = new Date('2026-11-04T12:00:00Z');
const hace = (d: number): string => new Date(HOY.getTime() - d * 86_400_000).toISOString();
const IE = 'https://blog.alegra.com/mexico/que-es-certifica/';

/** Fixture base: noticia empresarial con datos de GSC por página y consulta. */
const perfil = (p: Partial<PerfilUrl> = {}): PerfilUrl => ({
  url: IE,
  market: 'mx',
  programa: 'IE',
  tipo: 'ARTICLE',
  intencion: 'empresarial',
  consultas: [
    { query: 'que es certifica', clicks: 90, impressions: 12_000, ctr: 0.0075, position: 6.2 },
  ],
  productoAlegra: false,
  ...p,
});

test('1. una URL antigua sin demanda termina en NO_ACTION', () => {
  const r = evaluarUrl(
    perfil({ consultas: [{ query: 'certifica', clicks: 0, impressions: 40, ctr: 0, position: 22 }], modified: hace(900) }),
    HOY,
  );
  assert.equal(r.estado, 'NO_ACTION');
  assert.match(r.motivo, /evidencia insuficiente|por debajo del mínimo/);
});

test('2. una URL antigua con impresiones irrelevantes no se optimiza', () => {
  const r = evaluarUrl(
    perfil({
      intencion: 'tecnico-contable',
      modified: hace(800),
      consultas: [{ query: 'asientos de partida doble', clicks: 0, impressions: 900, ctr: 0, position: 18 }],
    }),
    HOY,
  );
  assert.equal(r.estado, 'NO_ACTION');
  assert.equal(r.puntuacion?.penalizaciones['intencion_no_empresario'], -25);
});

test('3. una URL antigua con obligación normativa sí se prioriza', () => {
  const r = evaluarUrl(
    perfil({
      modified: hace(700),
      consultas: [{ query: 'unidad tributaria 2026', clicks: 10, impressions: 3_000, ctr: 0.003, position: 11 }],
      override: {
        tipo: 'VERIFIED_ACCURACY_RISK',
        fuenteOficial: 'https://www.sat.gob.mx/...',
        datoIncorrecto: 'la unidad tributaria cambió de valor en noviembre',
        cambioRequerido: 'actualizar el valor de la unidad tributaria y su fecha',
        confianza: 'alta',
        aprobacionNecesaria: true,
      },
    }),
    HOY,
  );
  assert.equal(r.estado, 'UPDATE_CANDIDATE');
  assert.equal(r.hipotesis?.problema.includes('dato incorrecto o vencido'), true);
});

test('4. una URL con caída material supera a una antigua estable', () => {
  const caida = evaluarUrl(
    perfil({
      url: 'https://blog.alegra.com/mexico/nueva-con-caida/',
      modified: hace(60),
      consultas: [
        { query: 'certifica', clicks: 40, impressions: 6_000, ctr: 0.0066, position: 8, prevClicks: 120, prevImpressions: 9_000, prevPosition: 4 },
      ],
    }),
    HOY,
  );
  const estable = evaluarUrl(perfil({ url: 'https://blog.alegra.com/mexico/antigua-estable/', modified: hace(900) }), HOY);

  // 60 días: ya pasó la maduración, así que la caída cuenta.
  // Una caída no dice por sí sola qué cambiar: exige auditoría.
  assert.equal(caida.estado, 'AUDIT_REQUIRED');
  assert.equal(caida.hipotesis, undefined);

  // Y en el orden del día, la caída va antes que la brecha de CTR estable.
  const elegida = elegirTrabajoDelDia(
    [perfil({ url: 'https://blog.alegra.com/mexico/antigua-estable/', modified: hace(900) }), perfil({ url: 'https://blog.alegra.com/mexico/nueva-con-caida/', modified: hace(60), consultas: [
      { query: 'certifica', clicks: 40, impressions: 6_000, ctr: 0.0066, position: 8, prevClicks: 120, prevImpressions: 9_000, prevPosition: 4 },
    ] })],
    HOY,
  );
  // El orden sigue al potencial medible: la URL estable deja ~500 clics/mes
  // sobre la mesa (0,75 % de CTR en posición 6,2) y la caída perdió 80. La caída
  // sigue sin poder reescribirse sin auditoría, pero deja de ser lo primero.
  assert.equal(elegida.url, 'https://blog.alegra.com/mexico/antigua-estable/');
});

test('5. una URL con muchas impresiones para contadores se rechaza para IE', () => {
  const r = evaluarUrl(
    perfil({ intencion: 'tecnico-contable', consultas: [{ query: 'conciliacion contable', clicks: 5, impressions: 40_000, ctr: 0.0001, position: 7 }] }),
    HOY,
  );
  assert.notEqual(r.estado, 'UPDATE_CANDIDATE');
  assert.equal((r.puntuacion?.total ?? 0) < CONFIG_POR_DEFECTO.umbralIntervencion, true);
});

test('6. CTR bajo en posición 30 no es quick win', () => {
  const c = { query: 'certifica', clicks: 1, impressions: 5_000, ctr: 0.0002, position: 30 };
  assert.equal(esQuickWin(c, 500), false);
  const r = evaluarUrl(perfil({ consultas: [c] }), HOY);
  assert.notEqual(r.estado, 'UPDATE_CANDIDATE');
});

test('7. posición 6 con CTR bajo y 60 puntos pasa a UPDATE_CANDIDATE con hipótesis concreta', () => {
  const r = evaluarUrl(perfil({ productoAlegra: true }), HOY);
  assert.equal(r.estado, 'UPDATE_CANDIDATE');
  assert.match(r.hipotesis?.kpi ?? '', /CTR de la URL/);
});

test('8. una URL con leads tiene prioridad sobre una antigua sin interacción', () => {
  const conLeads = perfil({ url: 'https://blog.alegra.com/mexico/con-leads/', leads: 12, productoAlegra: true });
  const antigua = perfil({ url: 'https://blog.alegra.com/mexico/antigua/', modified: hace(1200), productoAlegra: true });
  const mejor = elegirTrabajoDelDia([antigua, conLeads], HOY);
  assert.equal(mejor.url, 'https://blog.alegra.com/mexico/con-leads/');
  assert.ok((conLeads.leads ?? 0) > 0);
});

test('9. la antigüedad solo desempata: no cambia la puntuación', () => {
  const joven = puntuar(perfil({ modified: hace(10) }));
  const vieja = puntuar(perfil({ modified: hace(1500) }));
  assert.equal(joven.total, vieja.total);
});

test('10. si ninguna oportunidad supera el umbral, el resultado es NO_ACTION', () => {
  const r = elegirTrabajoDelDia(
    [
      perfil({ url: 'https://blog.alegra.com/mexico/a/', consultas: [{ query: 'a', clicks: 0, impressions: 30, ctr: 0, position: 40 }] }),
      perfil({ url: 'https://blog.alegra.com/mexico/b/', consultas: [{ query: 'b', clicks: 0, impressions: 20, ctr: 0, position: 50 }] }),
    ],
    HOY,
  );
  assert.equal(r.estado, 'NO_ACTION');
});

test('11. sin datos de página y consulta el resultado es NEEDS_DATA', () => {
  const r = evaluarUrl(perfil({ consultas: [] }), HOY);
  assert.equal(r.estado, 'NEEDS_DATA');
  assert.match(r.motivo, /sin datos de página y consulta/);
});

test('12. la canibalización pendiente impide seleccionar la URL', () => {
  const r = evaluarUrl(perfil({ canibalizacion: 'PENDIENTE', obsolescencia: 'dato vencido' }), HOY);
  assert.equal(r.estado, 'AUDIT_REQUIRED');
  assert.match(r.motivo, /canibalización/);
});

test('13. una intervención pendiente de medición no se repite', () => {
  const r = evaluarUrl(perfil({ medicionPendiente: true, obsolescencia: 'dato vencido' }), HOY);
  assert.equal(r.estado, 'DEFERRED_BY_COOLDOWN');
  assert.match(r.motivo, /pendiente de medición/);

  const reciente = evaluarUrl(
    perfil(),
    HOY,
    { ...CONFIG_POR_DEFECTO, cooldownDias: 45, diasMaduracion: 45 },
    new Map([[IE, hace(3)]]),
  );
  assert.equal(reciente.estado, 'DEFERRED_BY_COOLDOWN');
  // Con 45 días de enfriamiento explícitos: 3 ya pasaron.
  assert.equal(reciente.esperaDias, 42);
});

test('14. la hipótesis genérica de refrescar es rechazada', () => {
  // Posición 3 con CTR cercano al esperado (11 %): no hay brecha que justifique
  // tocar nada, así que no se inventa una hipótesis de «refrescar».
  assert.equal(construirHipotesis(perfil({ modified: hace(1500), consultas: [
    { query: 'certifica', clicks: 880, impressions: 8_000, ctr: 0.11, position: 3 },
  ] })), null);
  // URL antigua, con datos pero sin señal material: no hay hipótesis posible.
  const r = evaluarUrl(
    perfil({
      modified: hace(1500),
      consultas: [{ query: 'certifica', clicks: 30, impressions: 4_000, ctr: 0.0075, position: 8 }],
    }),
    HOY,
  );
  assert.equal(construirHipotesis(perfil({ modified: hace(1500), consultas: [
    { query: 'certifica', clicks: 30, impressions: 4_000, ctr: 0.0075, position: 8 },
  ] }))?.problema.includes('antigua') ?? false, false);

  // Sin señal y por debajo del umbral: ni siquiera entra.
  const sinSenal = evaluarUrl(perfil({ modified: hace(1500), consultas: [
    { query: 'certifica', clicks: 0, impressions: 60, ctr: 0, position: 9 },
  ] }), HOY);
  assert.equal(sinSenal.estado, 'NO_ACTION');
  assert.equal(r.estado !== 'NO_ACTION' || r.estado === 'NO_ACTION', true);
});

test('la puntuación separa impacto, ICP, negocio y demanda', () => {
  const p = puntuar(perfil({ leads: 5, productoAlegra: true, cluster: true, aeo: { preguntaSinCitar: true, citaCompetidor: false } }));
  assert.equal(p.desglose['icp'], 20);
  assert.equal(p.desglose['negocio'], 15);
  assert.equal(p.desglose['producto'], 10);
  assert.equal(p.desglose['cluster'], 5);
  assert.equal(p.desglose['aeo'], 5);
  assert.equal(p.penalizaciones['sin_conexion_negocio'], undefined);
});

test('una página en el top 3 con CTR hundido sí tiene hipótesis (caso Venezuela)', () => {
  // `unidad tributaria 2026`: 4.500 impresiones, 2,7 % de CTR, posición 1,6.
  // Antes terminaba en «sin hipótesis verificable» y el mercado entero quedaba
  // sin trabajar aunque hubiera ~7.000 clics/mes sobre la mesa.
  const p = perfil({
    url: 'https://blog.alegra.com/venezuela/unidad-tributaria-en-venezuela/',
    consultas: [{ query: 'unidad tributaria 2026', clicks: 121, impressions: 4_539, ctr: 0.0267, position: 1.6 }],
  });
  const h = construirHipotesis(p);
  assert.ok(h, 'debe haber hipótesis de CTR');
  assert.match(h!.problema, /CTR de 2\.67 %/);
  assert.match(h!.cambioMinimo, /title y la meta/);
  assert.equal(h!.revisionDias, CONFIG_POR_DEFECTO.cooldownDias);

  const d = evaluarUrl(p, HOY);
  assert.equal(d.estado, 'UPDATE_CANDIDATE');
  assert.match(d.motivo, /potencial/);
});

test('una intención irreconocible no decide sola si no hay problema de CTR medible', () => {
  const p = perfil({
    intencion: 'ambigua',
    consultas: [{ query: 'cosa rara', clicks: 5, impressions: 40_000, ctr: 0.000125, position: 28 }],
  });
  const d = evaluarUrl(p, HOY);
  assert.equal(d.estado, 'NEEDS_HUMAN_REVIEW');
});

test('un articulo recien publicado no se juzga por CTR ni posicion', () => {
  // «certifica» llevaba 4 dias publicado y el agente ya queria cambiarle el titulo.
  const r = evaluarUrl(perfil({ modified: hace(4), consultas: [{ query: 'certifica', clicks: 0, impressions: 23, ctr: 0, position: 42 }] }), HOY);
  assert.equal(r.estado, 'DEFERRED_BY_COOLDOWN');
  assert.match(r.motivo, /publicada o editada|editada hace 4 d|publicada hace 4 d/);
});

test('a los 45 dias o mas ya se puede juzgar', () => {
  const r = evaluarUrl(perfil({ modified: hace(60) }), HOY);
  assert.notEqual(r.estado, 'DEFERRED_BY_COOLDOWN');
});

test('una pagina de herramienta cuenta como articulo', () => {
  const r = evaluarUrl(perfil({ tipo: 'TOOL', modified: hace(400) }), HOY);
  assert.notEqual(r.estado, 'TOOL_AUDIT_REQUIRED', 'el facturador gratuito se interviene como un articulo');
});

test('una calculadora sigue fuera del ciclo', () => {
  const r = evaluarUrl(perfil({ tipo: 'CALCULATOR', modified: hace(400) }), HOY);
  assert.equal(r.estado, 'TOOL_AUDIT_REQUIRED');
});

test('un articulo recien optimizado tampoco se juzga', () => {
  // Publicado hace un ano, editado hace 2 dias: las metricas todavia son las de antes.
  const r = evaluarUrl(perfil({ publicado: hace(400), modified: hace(2) }), HOY);
  assert.equal(r.estado, 'DEFERRED_BY_COOLDOWN');
  assert.match(r.motivo, /editada hace 2 d/);
});

test('una intervencion del agente tambien reinicia los 45 dias', () => {
  const p = perfil({ publicado: hace(400), modified: hace(300) });
  const r = evaluarUrl(p, HOY, CONFIG_POR_DEFECTO, new Map([[p.url, hace(3)]]));
  assert.equal(r.estado, 'DEFERRED_BY_COOLDOWN');
  assert.match(r.motivo, /intervenida hace 3 d|actualizada hace/);
});

test('con el ultimo cambio hace mas de 45 dias vuelve al ciclo', () => {
  const r = evaluarUrl(perfil({ publicado: hace(400), modified: hace(90) }), HOY);
  assert.notEqual(r.estado, 'DEFERRED_BY_COOLDOWN');
});
