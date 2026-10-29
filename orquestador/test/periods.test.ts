import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previousWindow, reportingCutoff, windowEndingAt, subDays, isoDate } from '../src/core/periods.ts';

test('la ventana tiene exactamente la longitud pedida', () => {
  const end = new Date('2026-10-26T00:00:00Z');
  const w = windowEndingAt(end, 28);
  assert.equal(w.start, '2026-09-29');
  assert.equal(w.end, '2026-10-26');
  assert.equal(w.days, 28);
});

test('la ventana anterior es contigua y de la misma longitud', () => {
  const w = windowEndingAt(new Date('2026-10-26T00:00:00Z'), 28);
  const prev = previousWindow(w);
  assert.equal(prev.end, '2026-09-28', 'la anterior debe terminar el día antes de que empiece la actual');
  assert.equal(prev.start, '2026-09-01');
  assert.equal(prev.days, 28);

  const gap = new Date(`${prev.end}T00:00:00Z`).getTime() - new Date(`${w.start}T00:00:00Z`).getTime();
  assert.equal(gap, -86_400_000, 'no debe haber hueco ni solape entre ventanas');
});

test('el corte de reporte descuenta el retraso de GSC', () => {
  const now = new Date('2026-10-28T12:00:00Z');
  assert.equal(isoDate(reportingCutoff(now, 3)), '2026-10-25');
  assert.equal(isoDate(reportingCutoff(now, 0)), '2026-10-28');
});

test('restar días cruza el cambio de mes correctamente', () => {
  assert.equal(isoDate(subDays(new Date('2026-03-02T00:00:00Z'), 2)), '2026-02-28');
});
