import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generadorPara, instruccionReparacion, puedeReintentar, repararHastaAprobar } from '../src/drafts/autorreparacion.ts';

const faltan = [{ id: 'fuente_oficial', nivel: 'MUST_COVER' }, { id: 'sujetos', nivel: 'MUST_COVER' }];

test('la correccion nombra solo lo que falta y prohibe reescribir', () => {
  const t = instruccionReparacion({ faltantes: faltan, protegidos: ['TABLA: CUFE vs CAFE'] });
  assert.match(t, /fuente_oficial/);
  assert.match(t, /sujetos/);
  assert.match(t, /NO se reescribe/);
  assert.match(t, /No toques estos bloques/);
});

test('un solo intento no basta para rendirse', async () => {
  let n = 0;
  const r = await repararHastaAprobar<string>({
    generar: async () => { n += 1; return `v${n}`; },
    validar: async (v) => ({ ok: v === 'v2', faltantes: v === 'v2' ? [] : faltan }),
    iniciales: { faltantes: faltan, maxIntentos: 3 },
  });
  assert.equal(r.ok, true);
  assert.equal(r.intentos.length, 2);
});

test('si nada pasa, devuelve agotado con el motivo real', async () => {
  const r = await repararHastaAprobar<string>({
    generar: async () => 'igual',
    validar: async () => ({ ok: false, faltantes: faltan }),
    iniciales: { faltantes: faltan, maxIntentos: 3 },
  });
  assert.equal(r.ok, false);
  assert.equal(r.agotado, true);
  assert.ok(r.intentos.length >= 2);
  assert.match(r.motivo, /fuente_oficial/);
});

test('el último intento no se degrada: sigue con el modelo principal', () => {
  assert.equal(generadorPara({ faltantes: faltan, maxIntentos: 3 }, 0), 'principal');
  assert.equal(generadorPara({ faltantes: faltan, maxIntentos: 3 }, 2), 'principal');
});

test('sin presupuesto para otro intento, no se reintenta', () => {
  assert.equal(puedeReintentar({ faltantes: faltan, maxIntentos: 3, presupuestoRestante: 100, costePorIntento: 500 }, 1), false);
  assert.equal(puedeReintentar({ faltantes: faltan, maxIntentos: 3, presupuestoRestante: 2000, costePorIntento: 500 }, 1), true);
});

test('con presupuesto justo cambia a barato en vez de detenerse', () => {
  assert.equal(generadorPara({ faltantes: faltan, maxIntentos: 3, presupuestoRestante: 550, costePorIntento: 500 }, 1), 'barato');
});

test('el segundo intento recibe la instruccion quirurgica', async () => {
  const vistas: string[] = [];
  await repararHastaAprobar<string>({
    generar: async (inst) => { vistas.push(inst); return inst ? 'corregido' : 'original'; },
    validar: async (v) => ({ ok: v === 'corregido', faltantes: v === 'corregido' ? [] : faltan }),
    iniciales: { faltantes: faltan, maxIntentos: 2 },
  });
  assert.equal(vistas.length, 2);
  assert.match(vistas[1] ?? '', /CORRECCIÓN PUNTUAL/);
});
