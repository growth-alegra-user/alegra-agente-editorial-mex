/**
 * Calendario editorial: ventanas de temporada.
 *
 * Lo que se prueba es lo que decide: cuándo se abre la ventana, qué página es la
 * del evento y qué pasa cuando no hay ninguna (se propone artículo nuevo) o
 * cuando la pieza está en enfriamiento (se avisa y no se toca).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  aplicarCalendario,
  cargarCalendario,
  esPiezaDelEvento,
  eventosActivos,
  ventanaDe,
  type ConfigCalendario,
  type EventoTemporada,
} from '../src/jobs/calendario.ts';
import type { PerfilUrl } from '../src/jobs/seleccion.ts';

const aguinaldo: EventoTemporada = {
  id: 'aguinaldo',
  nombre: 'Aguinaldo',
  consulta: 'aguinaldo',
  pico: { mes: 12, dia: 20 },
  anticipacion: 45,
  cola: 5,
  claves: ['aguinaldo'],
  fuente: 'https://www.diputados.gob.mx/LeyesBiblio/pdf/LFT.pdf',
  fuenteNombre: 'Ley Federal del Trabajo',
  cambio: 'actualiza monto, fecha límite y ejemplo',
};

const cfg: ConfigCalendario = { activo: true, eventos: [aguinaldo] };

const perfil = (url: string, consultas: Array<[string, number]>): PerfilUrl => ({
  url,
  market: 'mx',
  programa: 'IE',
  intencion: 'empresarial',
  consultas: consultas.map(([query, impressions]) => ({ query, clicks: 1, impressions, ctr: 0.01, position: 8 })),
});

test('la ventana abre con anticipación y cierra en el pico', () => {
  // 31 días antes del 20 de diciembre: abierta.
  const antes = ventanaDe(aguinaldo, new Date(Date.UTC(2026, 10, 19)));
  assert.equal(antes.abierta, true);
  assert.equal(antes.diasParaPico, 31);

  // 49 días antes: todavía no.
  assert.equal(ventanaDe(aguinaldo, new Date(Date.UTC(2026, 10, 1))).abierta, false);

  // El día del pico sigue abierta; un día después, con cola 5, también.
  assert.equal(ventanaDe(aguinaldo, new Date(Date.UTC(2026, 11, 20))).abierta, true);
  assert.equal(ventanaDe(aguinaldo, new Date(Date.UTC(2026, 11, 24))).abierta, true);
  // Fuera de la cola: cerrada.
  const despues = ventanaDe(aguinaldo, new Date(Date.UTC(2026, 11, 28)));
  assert.equal(despues.abierta, false);
  assert.equal(despues.diasParaPico, -8, 'se mide contra el pico que acaba de pasar, no contra el del año siguiente');
});

test('la pieza del evento se reconoce por slug o por consulta', () => {
  assert.equal(esPiezaDelEvento(aguinaldo, perfil('https://blog.alegra.com/mexico/aguinaldo-proporcional/', [])), true);
  // El caso real de México: la consulta del evento dentro de un slug más largo.
  assert.equal(esPiezaDelEvento(aguinaldo, perfil('https://blog.alegra.com/mexico/como-calcular-el-aguinaldo/', [])), true);
  assert.equal(
    esPiezaDelEvento(aguinaldo, perfil('https://blog.alegra.com/mexico/calculadora/', [['aguinaldo 2026', 500]])),
    true,
  );
  assert.equal(esPiezaDelEvento(aguinaldo, perfil('https://blog.alegra.com/mexico/isr/', [['isr mensual', 900]])), false);
});

test('una palabra genérica no marca el evento en la pieza equivocada', () => {
  const declaracion: EventoTemporada = {
    ...aguinaldo,
    id: 'declaracion-anual',
    nombre: 'Declaración anual de personas físicas',
    consulta: 'declaracion anual 2026 personas fisicas',
    claves: ['declaracion', 'anual', 'personas', 'fisicas'],
  };
  assert.equal(esPiezaDelEvento(declaracion, perfil('https://blog.alegra.com/mexico/declaracion-mensual-sat/', [])), false);
  assert.equal(
    esPiezaDelEvento(declaracion, perfil('https://blog.alegra.com/mexico/declaracion-anual-personas-morales-2026/', [])),
    true,
  );
});

test('con pieza: override de temporada sobre la que más impresiones acumula', () => {
  const perfiles = [
    perfil('https://blog.alegra.com/mexico/aguinaldo-proporcional/', [['aguinaldo proporcional', 400]]),
    perfil('https://blog.alegra.com/mexico/aguinaldo/', [['aguinaldo', 9_000]]),
  ];
  const r = aplicarCalendario(cfg, perfiles, new Date(Date.UTC(2026, 10, 19)));
  assert.equal(r.aplicados.length, 1);
  assert.equal(r.aplicados[0]?.url, 'https://blog.alegra.com/mexico/aguinaldo/');
  const ov = perfiles[1]?.override;
  assert.equal(ov?.tipo, 'SEASONAL_WINDOW');
  assert.match(String(ov?.datoIncorrecto), /31 día/);
});

test('gana la pieza cuyo slug nombra el evento, no la que solo lo menciona en una consulta', () => {
  const perfiles = [
    perfil('https://blog.alegra.com/mexico/como-se-calcula-el-isr', [['calculadora de aguinaldo', 20_000]]),
    perfil('https://blog.alegra.com/mexico/como-calcular-el-aguinaldo/', [['aguinaldo', 300]]),
  ];
  const r = aplicarCalendario(cfg, perfiles, new Date(Date.UTC(2026, 10, 19)));
  assert.equal(r.aplicados[0]?.url, 'https://blog.alegra.com/mexico/como-calcular-el-aguinaldo/');
});

test('sin pieza: propuesta de artículo nuevo con fuente oficial', () => {
  const r = aplicarCalendario(cfg, [], new Date(Date.UTC(2026, 10, 19)));
  assert.equal(r.creaciones.length, 1);
  assert.equal(r.creaciones[0]?.consulta, 'aguinaldo');
  assert.equal(r.creaciones[0]?.fuente, aguinaldo.fuente);
  assert.match(String(r.avisos[0]), /sin pieza que la cubra/);
});

test('pieza en enfriamiento: se avisa y no se marca nada', () => {
  const perfiles = [perfil('https://blog.alegra.com/mexico/aguinaldo/', [['aguinaldo', 9_000]])];
  const r = aplicarCalendario(cfg, perfiles, new Date(Date.UTC(2026, 10, 19)), { enfriamiento: () => 12 });
  assert.equal(r.aplicados.length, 0);
  assert.equal(perfiles[0]?.override, undefined);
  assert.match(String(r.avisos[0]), /enfriamiento \(12 días\)/);
});

test('un evento fuera de ventana no produce nada', () => {
  const r = aplicarCalendario(cfg, [], new Date(Date.UTC(2026, 6, 1)));
  assert.equal(r.aplicados.length, 0);
  assert.equal(r.creaciones.length, 0);
});

test('si la pieza existe pero no tiene datos, no se propone crear otra', () => {
  const r = aplicarCalendario(cfg, [], new Date(Date.UTC(2026, 10, 19)), {
    inventario: [{ url: 'https://blog.alegra.com/mexico/aguinaldo-como-se-calcula/', title: 'Aguinaldo' }],
  });
  assert.equal(r.creaciones.length, 0);
  assert.match(String(r.avisos[0]), /no tiene datos en la ventana/);
});

test('el calendario del repo se carga y trae fuentes oficiales', () => {
  for (const mercado of ['mx', 'pa', 've']) {
    const c = cargarCalendario('config/calendario', mercado);
    assert.equal(c.activo, true, `${mercado} debería estar activo`);
    assert.ok(c.eventos.length >= 3, `${mercado} necesita al menos tres eventos`);
    for (const e of c.eventos) {
      assert.match(e.fuente, /^https:\/\//, `${mercado}/${e.id}: la fuente debe ser una URL`);
      assert.ok(e.claves.length > 0, `${mercado}/${e.id}: sin claves no se reconoce la pieza`);
    }
  }
});

test('sin varios eventos activos, primero el más cercano al pico', () => {
  const cierre: EventoTemporada = { ...aguinaldo, id: 'cierre', nombre: 'Cierre fiscal', consulta: 'cierre fiscal', pico: { mes: 12, dia: 31 }, anticipacion: 45 };
  const lista = eventosActivos({ activo: true, eventos: [cierre, aguinaldo] }, new Date(Date.UTC(2026, 10, 19)));
  assert.equal(lista[0]?.evento.id, 'aguinaldo');
});
