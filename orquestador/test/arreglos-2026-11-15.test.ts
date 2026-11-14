import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createApprovalServer } from '../src/approvals/server.ts';
import { extractJson, repararTruncado } from '../src/llm/brief.ts';
import { generadorPara } from '../src/drafts/autorreparacion.ts';

/**
 * Los cuatro arreglos del 2026-11-15, cada uno con su caso real detrás.
 */

// 1. Un rechazo se tiene que poder abrir desde /hoy.
test('la ruta /p/ abre una carpeta de rechazo con mayúsculas en el nombre', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aprob-art-'));
  const carpeta = join(dir, 'propuestas', 've-rechazado-2026-11-13T13-22-52-854Z');
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, 'articulo.html'), '<h1>Artículo rechazado</h1>', 'utf8');

  const app = createApprovalServer({
    secret: 'secreto-de-prueba',
    logPath: join(dir, 'log.jsonl'),
    pendingPath: join(dir, 'pend.jsonl'),
    port: 0,
    dataDir: dir,
  });
  const port = await app.listen();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/p/ve/rechazado-2026-11-13T13-22-52-854Z/articulo.html`);
    assert.equal(res.status, 200, 'el enlace que emite /hoy tiene que funcionar');
    assert.match(await res.text(), /Artículo rechazado/);

    // Y no se puede salir de la carpeta con «..».
    const malo = await fetch(`http://127.0.0.1:${port}/p/ve/..%2F..%2Fetc/articulo.html`);
    assert.notEqual(malo.status, 200);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

// 2. Una respuesta cortada por el límite de tokens no pierde el día del mercado.
test('extractJson cierra un JSON cortado a media respuesta', () => {
  const cortado = '{"intent":"Informativa","causes":[{"claim":"El CTR es bajo","evidenceIds":["e1"]}],"outline":[{"h2":"Qué es la DIOT","purpose":"definir","h3":["Subtítulo"],"keywords":["diot 2026"]},{"h2":"Cómo se pre';
  const r = extractJson(cortado) as Record<string, unknown> | null;
  assert.ok(r, 'debe recuperar lo que sí llegó completo');
  assert.equal(r!.intent, 'Informativa');
  assert.ok(Array.isArray(r!.causes));
  assert.ok(Array.isArray(r!.outline));
});

test('repararTruncado no inventa: sin llaves no hay objeto', () => {
  assert.equal(repararTruncado('el modelo se puso a conversar'), null);
});

// 4. El último intento no va al modelo barato por ser el último.
test('generadorPara usa el modelo principal salvo que el presupuesto apriete', () => {
  const base = { faltantes: [] };
  assert.equal(generadorPara({ ...base, maxIntentos: 3 }, 2), 'principal', 'el último intento no se degrada');
  assert.equal(generadorPara({ ...base, presupuestoRestante: 30, costePorIntento: 30 }, 2), 'barato', 'sin presupuesto sí se abarata');
  assert.equal(generadorPara({ ...base, presupuestoRestante: 900, costePorIntento: 30 }, 2), 'principal');
  process.env.EDITORIAL_REPARACION_BARATA = '1';
  assert.equal(generadorPara(base, 0), 'barato');
  delete process.env.EDITORIAL_REPARACION_BARATA;
});
