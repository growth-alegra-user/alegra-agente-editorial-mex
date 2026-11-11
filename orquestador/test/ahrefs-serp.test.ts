import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lecturaDelSerp, type SerpItem } from '../src/connectors/ahrefs.ts';

const item = (position: number, url: string, tipo: string | null = null, dr: number | null = 40): SerpItem => ({
  url,
  position,
  tipo,
  dr,
});

test('dos dominios de autoridad en el top 5 anuncian que un título no basta', () => {
  const lectura = lecturaDelSerp([
    item(1, 'https://escolar.cele.unam.mx/rfc/', null, 88),
    item(2, 'https://www.sat.gob.mx/', null, 86),
    item(3, 'https://moffin.com/calcular_rfc', null, 21),
  ]);
  assert.match(lectura ?? '', /SERP dominada por dominios de autoridad \(2 en el top 5, DR 86-88\)/);
});

test('un solo dominio fuerte no basta para declarar la SERP perdida', () => {
  const lectura = lecturaDelSerp([
    item(1, 'https://blog.example/a', null, 35),
    item(2, 'https://www.sat.gob.mx/', null, 86),
    item(3, 'https://otro.example/b', null, 40),
  ]);
  assert.equal(lectura, null);
});

test('una respuesta directa en la SERP se marca como tal', () => {
  assert.match(lecturaDelSerp([item(1, 'https://example.com/a', 'question', 55)]) ?? '', /respuesta directa en la SERP \(example\.com\)/);
});

test('si arriba solo hay sitelinks, el clic no está en juego', () => {
  assert.match(
    lecturaDelSerp([item(1, 'https://x.com/a', 'sitelink', 70), item(2, 'https://x.com/b', 'sitelink', 70)]) ?? '',
    /solo sitelinks/,
  );
});

test('sin señal clara no se inventa una lectura', () => {
  assert.equal(lecturaDelSerp([item(1, 'https://blog.com/a', null, 35), item(2, 'https://b.com/b', null, 28)]), null);
  assert.equal(lecturaDelSerp([]), null);
});

test('las filas sin DR (sitelinks y agrupados) no cuentan como orgánico', () => {
  const lectura = lecturaDelSerp([
    item(1, 'https://youtube.com/x', null, null),
    item(1, 'https://youtube.com/y', null, 99),
    item(2, 'https://sat.gob.mx/', null, 86),
  ]);
  assert.match(lectura ?? '', /dominada por dominios de autoridad/);
});
