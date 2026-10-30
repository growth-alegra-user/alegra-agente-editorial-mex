import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceAccount } from '../src/auth.ts';

const EJEMPLO = {
  type: 'service_account',
  client_email: 'cuenta@proyecto.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
};

function limpiar(): void {
  delete process.env.GSC_SA_JSON_B64;
  delete process.env.GSC_SA_JSON;
  delete process.env.GSC_SA_PATH;
}

test('la cuenta de servicio se puede leer desde base64, sin archivo en disco', () => {
  limpiar();
  process.env.GSC_SA_JSON_B64 = Buffer.from(JSON.stringify(EJEMPLO)).toString('base64');
  const sa = serviceAccount();
  assert.equal(sa.client_email, EJEMPLO.client_email);
  limpiar();
});

test('también se acepta el JSON en claro', () => {
  limpiar();
  process.env.GSC_SA_JSON = JSON.stringify(EJEMPLO);
  assert.equal(serviceAccount().client_email, EJEMPLO.client_email);
  limpiar();
});

test('la variable tiene prioridad sobre la ruta del archivo', () => {
  limpiar();
  process.env.GSC_SA_PATH = '/ruta/que/no/existe.json';
  process.env.GSC_SA_JSON_B64 = Buffer.from(JSON.stringify(EJEMPLO)).toString('base64');
  // Si intentara leer el archivo, esto lanzaría.
  assert.equal(serviceAccount().client_email, EJEMPLO.client_email);
  limpiar();
});

test('sin ninguna de las tres, el error dice qué falta', () => {
  limpiar();
  assert.throws(() => serviceAccount(), /GSC_SA_PATH/);
  limpiar();
});
