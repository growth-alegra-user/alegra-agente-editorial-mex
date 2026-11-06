/**
 * Etapa 1 — las reglas de la estrategia.
 *
 * Lo que se prueba es que el veredicto salga de la evidencia y no del gusto: mismos
 * datos, misma decisión. Y que cuando no hay clics que recuperar, el agente no
 * toque el snippet «porque sí».
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { activoQueFalta, decidirEstrategia, demanda, renderEstrategia, type EvidenciaEtapa1 } from '../src/editorial/estrategia.ts';

const consulta = (query: string, impresiones: number, clics: number, posicion: number) => ({
  query,
  clics,
  impresiones,
  ctr: impresiones > 0 ? clics / impresiones : 0,
  posicion,
});

const ev = (parcial: Partial<EvidenciaEtapa1> = {}): EvidenciaEtapa1 => ({
  market: 'mx',
  url: 'https://blog.alegra.com/mexico/practicas-indebidas-al-emitir-facturas',
  consultas: [consulta('prácticas indebidas al emitir facturas', 162, 2, 5.5)],
  consultasPrevias: [],
  contenido: { palabras: 4814, h2: 9, h3: 16, tablas: 0, enlacesInternos: 6, enlacesExternos: 14, elementosLista: 40 },
  canibalizacion: [],
  diasPublicada: 45,
  ...parcial,
});

test('poca demanda y sin tabla: intervenir solo el formato, P3', () => {
  const v = decidirEstrategia(ev());
  assert.equal(v.decision, 'INTERVENIR');
  assert.equal(v.alcance, 'SECTION', 'no se toca título ni snippet: no hay clics que recuperar');
  assert.equal(v.prioridad, 'P3');
  assert.equal(v.activo, 'TABLA');
  assert.ok(v.motivos.some((m) => /demanda casi nula/.test(m)));
});

test('misma demanda pero con tabla ya puesta: se mantiene', () => {
  const v = decidirEstrategia(ev({ contenido: { palabras: 4814, h2: 9, h3: 16, tablas: 2, enlacesInternos: 6, enlacesExternos: 14, elementosLista: 40 } }));
  assert.equal(v.decision, 'MANTENER');
  assert.equal(v.prioridad, 'P3');
});

test('CTR hundido con potencial: se arregla el snippet, no el cuerpo', () => {
  const v = decidirEstrategia(
    ev({ consultas: [consulta('constancia de situación fiscal', 133_455, 920, 9.1)] }),
  );
  assert.equal(v.decision, 'INTERVENIR');
  assert.equal(v.alcance, 'MINIMAL');
  assert.ok(v.metricas.potencial >= 100, `potencial ${v.metricas.potencial}`);
  assert.ok(['P1', 'P2'].includes(v.prioridad));
});

test('posición mala con mucha demanda: el problema es el contenido', () => {
  const v = decidirEstrategia(
    ev({ consultas: [consulta('como facturar un ticket', 60_000, 1200, 18.4)] }),
  );
  assert.equal(v.decision, 'INTERVENIR');
  assert.equal(v.alcance, 'STRUCTURAL');
  assert.ok(v.motivos.some((m) => /posición 18.4/.test(m)));
});

test('rinde lo esperado: no se toca', () => {
  const v = decidirEstrategia(ev({ consultas: [consulta('tema sano', 30_000, 3_300, 2.1)] }));
  assert.equal(v.decision, 'MANTENER');
  assert.equal(v.alcance, null);
});

test('una consulta con dueño se declara y no se reclama', () => {
  const v = decidirEstrategia(
    ev({
      consultas: [consulta('prácticas indebidas al emitir facturas', 162, 2, 5.5)],
      canibalizacion: [
        { query: 'prácticas indebidas al emitir facturas', dueno: 'https://blog.alegra.com/mexico/otra', posicionDueno: 3.2 },
      ],
    }),
  );
  assert.equal(v.bloqueadas.length, 1);
  assert.ok(v.motivos.some((m) => /ya tiene dueño/.test(m)));
});

test('la tendencia se calcula solo si hay ventana anterior', () => {
  const conPrevia = decidirEstrategia(ev({ consultasPrevias: [consulta('x', 100, 1, 6)] }));
  assert.ok(conPrevia.metricas.tendencia !== null);
  assert.ok(conPrevia.metricas.tendencia > 0);

  const sinPrevia = decidirEstrategia(ev());
  assert.equal(sinPrevia.metricas.tendencia, null);
  assert.ok(sinPrevia.motivos.some((m) => /sin ventana anterior comparable/.test(m)));
});

test('la demanda se mide en impresiones, no en clics', () => {
  assert.equal(demanda([consulta('a', 120, 3, 5), consulta('b', 80, 0, 9)]), 200);
});

test('el activo que falta se deduce del HTML', () => {
  assert.equal(activoQueFalta({ palabras: 4000, h2: 8, h3: 4, tablas: 0, enlacesInternos: 3, enlacesExternos: 2, elementosLista: 12 }), 'TABLA');
  assert.equal(activoQueFalta({ palabras: 4000, h2: 8, h3: 4, tablas: 1, enlacesInternos: 3, enlacesExternos: 2, elementosLista: 12 }), 'NINGUNO');
  assert.equal(activoQueFalta({ palabras: 400, h2: 2, h3: 0, tablas: 0, enlacesInternos: 1, enlacesExternos: 0, elementosLista: 2 }), 'NINGUNO');
  assert.equal(activoQueFalta(null), 'NINGUNO');
});

test('el documento nombra la decisión y la evidencia', () => {
  const e = ev();
  const md = renderEstrategia(decidirEstrategia(e), e);
  assert.match(md, /ETAPA 1/);
  assert.match(md, /\*\*INTERVENIR\*\*/);
  assert.match(md, /162/);
  assert.match(md, /0 tablas/);
});

test('la etapa 1 se puede evaluar con filas dirigidas a la URL', async () => {
  const { evidenciaDesdeFilas } = await import('../src/editorial/evidencia.ts');
  const { decidirEstrategia } = await import('../src/editorial/estrategia.ts');

  const fila = (page: string, query: string, clicks: number, impressions: number, position: number) => ({
    page,
    query,
    clicks,
    impressions,
    ctr: impressions ? clicks / impressions : 0,
    position,
  });
  const url = 'https://blog.alegra.com/mexico/articulo-sano';

  const sano = evidenciaDesdeFilas({
    market: 'mx',
    url,
    filasActuales: [fila(url + '/', 'consulta sana', 120, 4000, 3.2), fila('https://blog.alegra.com/mexico/otro', 'otra', 90, 3000, 4)],
    filasPrevias: [fila(url, 'consulta sana', 110, 3800, 3.3)],
  });
  assert.equal(sano.consultas.length, 1, 'solo las filas de esa URL');
  assert.equal(decidirEstrategia(sano).decision, 'MANTENER');

  const hundido = evidenciaDesdeFilas({
    market: 'mx',
    url,
    filasActuales: [fila(url, 'consulta sana', 16, 40000, 5.4)],
    filasPrevias: [fila(url, 'consulta sana', 40, 30000, 5)],
  });
  const v = decidirEstrategia(hundido);
  assert.equal(v.decision, 'INTERVENIR');
  assert.equal(v.alcance, 'MINIMAL');

  const sinDatos = evidenciaDesdeFilas({ market: 'mx', url, filasActuales: [], filasPrevias: [] });
  assert.equal(sinDatos.consultas.length, 0, 'sin filas el ciclo no puede concluir nada');
});
