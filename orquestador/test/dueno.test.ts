import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirDueno, explicarDueno } from '../src/editorial/dueno.ts';

const fila = (page: string, impressions: number, clicks = 0, position = 5) => ({ page, impressions, clicks, position });

test('el dueño es la URL del mercado con más impresiones', () => {
  const d = elegirDueno(
    [
      fila('https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat/', 243232, 5600, 6.8),
      fila('https://blog.alegra.com/venezuela/rif-persona-natural/', 1200, 30, 9),
    ],
    { basePath: '/venezuela', host: 'blog.alegra.com' },
  );
  assert.equal(d?.url, 'https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat/');
  assert.equal(d?.impresiones, 243232);
  assert.match(explicarDueno(d!), /243[,.]232 impresiones/);
});

test('www.alegra.com no cuenta como dueño del blog', () => {
  const d = elegirDueno(
    [fila('https://www.alegra.com/venezuela/facturacion-electronica/', 90000), fila('https://blog.alegra.com/venezuela/x/', 300)],
    { basePath: '/venezuela', host: 'blog.alegra.com' },
  );
  assert.equal(d?.url, 'https://blog.alegra.com/venezuela/x/', 'solo el blog del mercado');
});

test('otro mercado no es dueño', () => {
  const d = elegirDueno([fila('https://blog.alegra.com/mexico/seniat-rif/', 50000)], { basePath: '/venezuela' });
  assert.equal(d, null, 'una URL de México no atiende una consulta de Venezuela');
});

test('poca señal no bloquea una pieza nueva', () => {
  const d = elegirDueno([fila('https://blog.alegra.com/panama/x/', 12)], { basePath: '/panama' });
  assert.equal(d, null, '12 impresiones no son un dueño: se puede crear');

  const conUmbral = elegirDueno([fila('https://blog.alegra.com/panama/x/', 250)], { basePath: '/panama', minimoImpresiones: 200 });
  assert.equal(conUmbral?.url, 'https://blog.alegra.com/panama/x/');
});

test('sin filas no hay dueño', () => {
  assert.equal(elegirDueno([], { basePath: '/mexico' }), null);
  assert.equal(elegirDueno([fila('', 5000)], { basePath: '/mexico' }), null);
});
