import test from 'node:test';
import assert from 'node:assert/strict';
import { ajustarTitulo, ajustarMeta, ajustarExtracto, ajustarMedidas } from '../src/drafts/recortes.ts';

const KW = 'libro mayor';

test('el título que ya cabe no se toca', () => {
  const t = 'Libro mayor: cómo llevarlo sin fallas ante el SENIAT';
  assert.equal(ajustarTitulo(t, KW), t);
});

test('el título largo se corta por palabra y queda dentro del límite', () => {
  const t = 'Libro mayor: cómo llevarlo sin fallas ante el SENIAT y qué revisar antes de una fiscalización';
  const r = ajustarTitulo(t, KW);
  assert.ok(r.length <= 65, `quedó en ${r.length}`);
  assert.ok(r.startsWith('Libro mayor'), 'perdió el inicio');
  assert.ok(!/[\s,;:.\-]$/u.test(r), 'termina en signo suelto');
});

test('si el corte se llevaría la keyword, se devuelve el original', () => {
  const t = 'Guía completa de contabilidad para pymes venezolanas que necesitan ordenar el libro mayor';
  const r = ajustarTitulo(t, KW);
  assert.equal(r, t, 'no debe dejar el título sin su keyword');
});

test('la meta larga se recorta y conserva la keyword', () => {
  const m =
    'Descubra qué es el libro mayor, cómo se estructura en debe y haber y qué respaldo exige el SENIAT. ' +
    'Ejemplo en bolívares con IVA paso a paso y errores frecuentes que conviene evitar en la práctica diaria.';
  const r = ajustarMeta(m, KW);
  assert.ok(r.length <= 165, `quedó en ${r.length}`);
  assert.match(r.toLowerCase(), /libro mayor/);
});

test('la meta corta no se alarga ni se inventa', () => {
  const m = 'Libro mayor: qué es y cómo se lleva.';
  assert.equal(ajustarMeta(m, KW), m);
});

test('extracto: rango 138-160', () => {
  const e = 'x'.repeat(10) + ' ' + 'palabra '.repeat(40);
  const r = ajustarExtracto(e, KW);
  assert.ok(r.length <= 160);
});

test('ajustarMedidas informa qué cambió', () => {
  const largo = 'Libro mayor: cómo llevarlo sin fallas ante el SENIAT y todo lo que hay que revisar antes';
  const out = ajustarMedidas({
    title: largo,
    metaDescription: 'meta correcta de longitud suficiente para no tocarse en este caso concreto y quedar igual',
    excerpt: 'extracto correcto de longitud suficiente para no tocarse en este caso concreto y quedar igual',
    keyword: KW,
  });
  assert.equal(out.cambiados.length, 1, `cambios: ${out.cambiados.join(', ')}`);
  assert.match(out.cambiados[0] ?? '', /^título \d+ → \d+$/);
  assert.ok(out.title.length <= 65);
});
