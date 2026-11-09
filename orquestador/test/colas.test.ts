import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colaDeCreacion, colaDeIntervencion, elegirTurno } from '../src/jobs/colas.ts';
import type { FilaParetoConEstado } from '../src/jobs/pareto.ts';

const pagina = (url: string, potencial: number, estado: FilaParetoConEstado['estado'] = 'libre'): FilaParetoConEstado => ({
  url,
  impresiones: 40_000,
  clics: 40,
  ctr: 0.001,
  posicion: 7,
  consultaTop: `consulta de ${url}`,
  consultas: 5,
  potencial,
  brecha: 0.9,
  estado,
});

const consulta = (query: string, impressions: number) => ({ query, impressions, clicks: 0, ctr: 0, position: 12 });

test('la cola de intervención solo trae páginas libres con potencial', () => {
  const cola = colaDeIntervencion(
    [pagina('/a', 300), pagina('/b', 5), pagina('/c', 200, 'en-frio'), pagina('/d', 120)],
    { enEnfriamiento: new Set(), max: 12 },
  );
  assert.deepEqual(cola.map((c) => c.url), ['/a', '/d'], 'fuera las de poco potencial y las que están en frío');
  assert.equal(cola[0]!.prioridad, 300);
  assert.equal(cola[0]!.tipo, 'INTERVENIR');
  assert.equal(cola[0]!.query, 'consulta de /a', 'la keyword es la consulta que más impresiones aporta a esa URL');
});

test('una página en enfriamiento no vuelve a la cola todavía', () => {
  const cola = colaDeIntervencion([pagina('https://blog.alegra.com/mexico/a/', 300)], {
    enEnfriamiento: new Set(['https://blog.alegra.com/mexico/a']),
  });
  assert.equal(cola.length, 0, 'sin barra final también coincide');
});

test('una página intervenida hace más de 45 días vuelve a la cola', () => {
  // El enfriamiento se calcula por fecha (marcarEstados): `enEnfriamiento` solo
  // trae las que siguen dentro de la ventana, no todo lo trabajado alguna vez.
  const cola = colaDeIntervencion([pagina('https://blog.alegra.com/mexico/a/', 300)], {
    enEnfriamiento: new Set(),
  });
  assert.deepEqual(cola.map((c) => c.url), ['https://blog.alegra.com/mexico/a/']);
});

test('la cola de creación trae solo la demanda que nadie atiende', () => {
  const cola = colaDeCreacion(
    [consulta('libre', 5000), consulta('con dueno', 9000), consulta('poca', 100)],
    { duenio: (q) => (q === 'con dueno' ? 3000 : 0), yaTrabajadas: new Set() },
  );
  assert.deepEqual(cola.map((c) => c.query), ['libre']);
  assert.equal(cola[0]!.prioridad, 5000, 'la prioridad de creación son las impresiones libres');
  assert.equal(cola[0]!.url, undefined, 'crear no tiene URL todavía');
});

test('rotación: tres intervenciones seguidas piden crear', () => {
  const d = elegirTurno({ intervencionesSeguidas: 3, creacionesSeguidas: 0, candidatasA: 30, candidatasB: 5 });
  assert.deepEqual(d, { turno: 'CREAR', motivo: '3 intervenciones seguidas: toca crear' });
});

test('rotación: dos creaciones seguidas piden intervenir', () => {
  const d = elegirTurno({ intervencionesSeguidas: 0, creacionesSeguidas: 2, candidatasA: 3, candidatasB: 40 });
  assert.equal(d?.turno, 'INTERVENIR');
});

test('sin racha, manda la cola con más candidatas', () => {
  assert.equal(elegirTurno({ intervencionesSeguidas: 1, creacionesSeguidas: 0, candidatasA: 20, candidatasB: 4 })?.turno, 'INTERVENIR');
  assert.equal(elegirTurno({ intervencionesSeguidas: 0, creacionesSeguidas: 1, candidatasA: 4, candidatasB: 20 })?.turno, 'CREAR');
});

test('una cola vacía manda a la otra; las dos vacías no eligen nada', () => {
  assert.deepEqual(elegirTurno({ intervencionesSeguidas: 5, creacionesSeguidas: 0, candidatasA: 0, candidatasB: 7 }), {
    turno: 'CREAR',
    motivo: 'la cola de intervención está vacía',
  });
  assert.equal(elegirTurno({ intervencionesSeguidas: 0, creacionesSeguidas: 5, candidatasA: 9, candidatasB: 0 })?.turno, 'INTERVENIR');
  assert.equal(elegirTurno({ intervencionesSeguidas: 0, creacionesSeguidas: 0, candidatasA: 0, candidatasB: 0 }), null);
});

test('la rotación no fuerza crear si no hay nada que crear', () => {
  const d = elegirTurno({ intervencionesSeguidas: 9, creacionesSeguidas: 0, candidatasA: 12, candidatasB: 0 });
  assert.equal(d?.turno, 'INTERVENIR');
});
