import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowed, guardedFetch, MutationBlockedError, listRules, OFFICIAL_HOSTS } from '../src/connectors/guard.ts';

test('permite las consultas de lectura de GSC y Ahrefs', () => {
  assert.ok(isAllowed('POST', 'https://searchconsole.googleapis.com/webmasters/v3/sites/sc-domain%3Aalegra.com/searchAnalytics/query').allowed);
  assert.ok(isAllowed('GET', 'https://api.ahrefs.com/v3/keywords-explorer/overview').allowed);
  assert.ok(isAllowed('GET', 'https://api.ahrefs.com/v3/serp-overview/serp-overview').allowed);
  assert.ok(isAllowed('POST', 'https://oauth2.googleapis.com/token').allowed);
});

test('DataForSEO ya no está en la lista: el agente usa Ahrefs y Search Console', () => {
  assert.equal(isAllowed('POST', 'https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live').allowed, false);
});

test('WordPress: crear y actualizar contenido sí; nada más', () => {
  const base = 'https://blog.alegra.com/panama/wp-json/wp/v2';

  // Permitido por diseño: crear una entrada y actualizar el contenido de una.
  assert.equal(isAllowed('POST', `${base}/posts`).allowed, true);
  assert.equal(isAllowed('POST', `${base}/posts/19337`).allowed, true);

  // Prohibido: borrar, reemplazar por PUT/PATCH, tocar usuarios, medios o
  // cualquier ruta anidada dentro de una entrada.
  for (const [method, url] of [
    ['PUT', `${base}/posts/19337`],
    ['PATCH', `${base}/posts/19337`],
    ['DELETE', `${base}/posts/19337`],
    ['DELETE', `${base}/posts`],
    ['POST', `${base}/users`],
    ['POST', `${base}/plugins`],
    ['POST', `${base}/posts/19337/meta`],
  ] as const) {
    assert.equal(isAllowed(method, url).allowed, false, `${method} ${url} debía bloquearse`);
  }

  // La biblioteca de medios sí se permite, y solo para subir la portada.
  // Sin esto no hay imagen principal. Nunca DELETE: no se borra material.
  assert.equal(isAllowed('POST', `${base}/media`).allowed, true);
  assert.equal(isAllowed('DELETE', `${base}/media/999`).allowed, false);
});

test('bloquea escrituras incluso contra hosts permitidos', () => {
  // POST a DataForSEO está permitido, pero sólo en rutas /live. Un endpoint de
  // gestión de tareas o de escritura no debe pasar.
  assert.equal(isAllowed('POST', 'https://api.dataforseo.com/v3/merchant/amazon/products/task_post').allowed, false);
  assert.equal(isAllowed('DELETE', 'https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live').allowed, false);
  // GSC sólo expone su query de lectura; cualquier otra ruta cae.
  assert.equal(isAllowed('PUT', 'https://searchconsole.googleapis.com/webmasters/v3/sites').allowed, false);
});

test('bloquea http sin TLS, la red interna y las rutas de nuestros propios sitios', () => {
  // Desde el 30-11 un GET https a un host ajeno SÍ se permite: es lo que hace
  // `leerFuente` al comprobar una fuente oficial, y antes lo hacía con `fetch`
  // crudo por fuera del guard.
  assert.equal(isAllowed('GET', 'https://example.com/v3/keywords_data/x/live').allowed, true);
  // Lo que sigue prohibido: http, red interna y cualquier escritura.
  assert.equal(isAllowed('GET', 'http://api.dataforseo.com/v3/appendix/user_data').allowed, false);
  assert.equal(isAllowed('GET', 'https://127.0.0.1:4180/pendientes').allowed, false);
  assert.equal(isAllowed('GET', 'https://192.168.1.10/wp-json/').allowed, false);
  // Nuestros propios sitios solo por las reglas explícitas.
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-json/wp/v2/users').allowed, false);
  assert.equal(isAllowed('POST', 'https://example.com/algo').allowed, false);
  assert.equal(isAllowed('POST', 'not-a-url').allowed, false);
});

test('todo dominio del catálogo oficial está permitido (las dos listas son la misma)', async () => {
  // Esta prueba es la que impide repetir el fallo del 30-11: 12 de 19 dominios
  // del catálogo no estaban en la allowlist, así que el ciclo bloqueaba la fuente
  // que él mismo había elegido.
  const { readdirSync, readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dir = join(import.meta.dirname, '..', 'config', 'official-sources');
  const sinPermiso: string[] = [];
  for (const archivo of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const texto = readFileSync(join(dir, archivo), 'utf8');
    for (const m of texto.matchAll(/https?:\/\/[^"\\\s]+/g)) {
      const url = m[0].replace(/[.,)]+$/, '');
      if (!isAllowed('GET', url).allowed) sinPermiso.push(`${archivo}: ${url}`);
    }
  }
  assert.deepEqual(sinPermiso, [], `el catálogo entrega URLs que el guard bloquea:\n${sinPermiso.join('\n')}`);
});

test('guardedFetch lanza antes de tocar la red y registra el intento', async () => {
  const blocked: Array<{ method: string; url: string }> = [];
  await assert.rejects(
    () => guardedFetch('https://blog.alegra.com/panama/wp-json/wp/v2/posts/19337', { method: 'DELETE' }, blocked),
    (err: unknown) => err instanceof MutationBlockedError,
  );
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0]!.method, 'DELETE');
});

test('la allowlist es explícita y auditable', () => {
  const rules = listRules();
  // Una allowlist deja de ser garantía cuando crece sin control.
  assert.ok(rules.every((r) => r.reason.length > 0), 'cada regla debe declarar por qué existe');

  // Las fuentes oficiales entran solo como GET y solo para los hosts del catálogo.
  const oficiales = rules.filter((r) => OFFICIAL_HOSTS.includes(r.host));
  assert.equal(oficiales.length, OFFICIAL_HOSTS.length);
  assert.ok(oficiales.every((r) => r.method === 'GET'), 'las fuentes oficiales nunca se escriben');

  // El núcleo (Google, DataForSEO, WordPress, LiteLLM) sigue siendo corto y revisable a ojo.
  // 18 desde el 30-11: la regla 17 es la lectura de la página pública, que necesita
  // el postflight de la URL (título, meta, canonical, noindex, H1 sobre el HTML servido).
  const nucleo = rules.filter((r) => !OFFICIAL_HOSTS.includes(r.host));
  assert.ok(nucleo.length <= 18, `núcleo demasiado largo: ${nucleo.length}`);

  // Sin reglas duplicadas.
  const claves = rules.map((r) => `${r.method} ${r.host} ${r.pathPattern.source}`);
  assert.equal(new Set(claves).size, claves.length, 'hay reglas repetidas');
});

test('leer el historial de revisiones de una entrada no está bloqueado', () => {
  const r = isAllowed(
    'GET',
    'https://blog.alegra.com/venezuela/wp-json/wp/v2/posts/232814/revisions?per_page=10&context=edit',
  );
  assert.equal(r.allowed, true, 'la intervención necesita comparar el historial antes de editar');
});

test('un borrado de entrada sigue prohibido', () => {
  assert.equal(isAllowed('DELETE', 'https://blog.alegra.com/venezuela/wp-json/wp/v2/posts/232814').allowed, false);
});

test('leer una entrada concreta por id (para revisar borradores) está permitido', () => {
  const r = isAllowed('GET', 'https://blog.alegra.com/venezuela/wp-json/wp/v2/posts/233185');
  assert.equal(r.allowed, true, 'sin esto no se puede revisar ni publicar un borrador');
});

test('leer la página publicada está permitido; el panel y el POST no', () => {
  // La lectura del HTML servido es lo que permite el postflight de la URL.
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/buen-fin-estimulo-pagos-electronicos/').allowed, true);
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/panama/validar-factura-electronica-en-panama/').allowed, true);
  // Nada del panel ni escrituras por esa regla.
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-admin/post.php').allowed, false);
  assert.equal(isAllowed('GET', 'https://blog.alegra.com/mexico/wp-login.php').allowed, false);
  assert.equal(isAllowed('POST', 'https://blog.alegra.com/mexico/buen-fin-estimulo-pagos-electronicos/').allowed, false);
});
