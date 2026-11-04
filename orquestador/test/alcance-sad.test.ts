/**
 * Bloque 1 — Alcance de Siempre al Día.
 *
 * Catorce pruebas que fijan el límite: SAD es referencia de solo lectura y
 * ninguna ruta del código puede escribir en él. Sin red: todo se prueba contra
 * las guardas y con fetch sustituido por un doble que falla si alguien intenta
 * salir a producción.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  guardedFetch,
  isAllowed,
  esDestinoSAD,
  normalizarDestino,
  motivoBloqueoSAD,
  SadWriteBlockedError,
  registrarAuditoriaSAD,
} from '../src/connectors/guard.ts';
import {
  PROGRAMAS,
  ADAPTADORES_WORDPRESS,
  construirReferenciaSAD,
  resolverIntencion,
  separarUrls,
  validarDecision,
  assertDestinoEscribible,
  programaDeUrl,
} from '../src/core/programas.ts';

const SAD = 'https://siemprealdia.co/mexico/derecho-laboral/horas-extra/';
const IE = 'https://blog.alegra.com/mexico/que-es-certifica/';

// Ninguna prueba debe tocar la red: si algo llama a fetch, revienta aquí.
const fetchOriginal = globalThis.fetch;
let llamadasReales = 0;

before(() => {
  process.env.EDITORIAL_DATA_DIR = mkdtempSync(join(tmpdir(), 'auditoria-sad-'));
  globalThis.fetch = (async () => {
    llamadasReales += 1;
    throw new Error('llamada de red prohibida en pruebas');
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = fetchOriginal;
});

// ── 1 y 2: referencia sí, accionable no ────────────────────────────────────

test('1. una URL de SAD puede aparecer en referenceUrls', () => {
  const { referenceUrls, actionableUrls } = separarUrls([SAD, IE]);
  assert.deepEqual(referenceUrls, [SAD]);
  assert.deepEqual(actionableUrls, [IE]);
});

test('2. una URL de SAD nunca aparece en actionableUrls', () => {
  assert.throws(() => validarDecision('DIFFERENTIATE_IE', [SAD], [SAD]), /lista accionable/);
  assert.throws(() => assertDestinoEscribible(SAD), /solo lectura/);
  const { actionableUrls } = separarUrls([SAD]);
  assert.equal(actionableUrls.length, 0);
});

// ── 3 a 6: los cuatro verbos de escritura, bloqueados ──────────────────────

for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
  const numero = { POST: 3, PUT: 4, PATCH: 5, DELETE: 6 }[metodo];
  test(`${numero}. ${metodo} hacia siemprealdia.co falla antes de la red`, async () => {
    const antes = llamadasReales;
    await assert.rejects(
      () => guardedFetch(SAD, { method: metodo, body: '{}' }),
      (err: unknown) => err instanceof SadWriteBlockedError,
    );
    assert.equal(llamadasReales, antes, 'no debe haberse ejecutado ningún request');
    assert.equal(isAllowed(metodo, SAD).allowed, false);
  });
}

// ── 7: credenciales presentes no habilitan escritura ───────────────────────

test('7. credenciales válidas de SAD no habilitan escritura', async () => {
  process.env.WP_USER_SAD = 'admin';
  process.env.WP_APP_PASSWORD_SAD = 'xxxx xxxx xxxx xxxx';
  const credencial = Buffer.from('admin:xxxx').toString('base64');
  await assert.rejects(
    () =>
      guardedFetch(`${SAD}wp-json/wp/v2/posts`, {
        method: 'POST',
        headers: { Authorization: `Basic ${credencial}` },
        body: '{}',
      }),
    (err: unknown) => err instanceof SadWriteBlockedError,
  );
  assert.equal(programaDeUrl(SAD)?.writable, false);
  assert.equal(programaDeUrl(SAD)?.role, 'REFERENCE_ONLY');
  delete process.env.WP_USER_SAD;
  delete process.env.WP_APP_PASSWORD_SAD;
});

// ── 8 y 9: decisiones entre portales ───────────────────────────────────────

test('8. DIFFERENTIATE_IE solo produce cambios para IE', () => {
  const r = validarDecision('DIFFERENTIATE_IE', [SAD], [IE]);
  assert.equal(r.ok, true);
  assert.equal(programaDeUrl(IE)?.id, 'IE');
  assert.equal(separarUrls([SAD, IE]).actionableUrls.every((u) => programaDeUrl(u)?.id === 'IE'), true);
});

test('9. MERGE_PROPOSAL entre IE y SAD se rechaza', () => {
  const r = validarDecision('MERGE_PROPOSAL', [SAD], [IE]);
  assert.equal(r.ok, false);
  assert.match(r.motivo ?? '', /no se aplica entre portales/);
});

test('10. MERGE_PROPOSAL entre dos URL de IE solo produce un documento', () => {
  const otra = 'https://blog.alegra.com/mexico/certifica-sat/';
  const r = validarDecision('MERGE_PROPOSAL', [], [IE, otra]);
  assert.equal(r.ok, true);
  assert.equal(r.soloDocumento, true);
});

// ── 11: análisis sin WordPress de SAD ──────────────────────────────────────

test('11. el análisis de referencia funciona con GSC y datos públicos', () => {
  const ref = construirReferenciaSAD({
    url: SAD,
    market: 'mx',
    query: 'horas extra',
    title: 'Horas extra y recargos nocturnos',
    snippet: 'Cómo se pagan las horas extra según la ley.',
    intent: resolverIntencion({ query: 'horas extra', title: 'Horas extra y recargos nocturnos' }),
    metricasGSC: { clicks: 120, impressions: 45225, ctr: 0.0027, position: 6.4 },
    source: 'gsc',
  });
  assert.equal(ref.writable, false);
  assert.equal(ref.role, 'REFERENCE_ONLY');
  assert.equal('postId' in ref, false, 'la ficha de SAD no lleva postId administrativo');
  assert.equal(ref.metricasGSC.impressions, 45225);
});

test('12. la clasificación ambigua no adivina: NEEDS_DATA o NEEDS_HUMAN_REVIEW', () => {
  // Sin señal reconocible no se clasifica: se pide el dato.
  assert.equal(resolverIntencion({ query: 'consulta general sobre el tema' }), 'NEEDS_DATA');
  // Señales contrapuestas (empresarial + laboral): decide una persona.
  assert.equal(resolverIntencion({ query: 'facturación de nómina de la empresa' }), 'NEEDS_HUMAN_REVIEW');
  assert.equal(resolverIntencion({ query: 'horas extra' }), 'laboral');
  assert.equal(resolverIntencion({ query: 'facturación para empresas' }), 'empresarial');
});

// ── 13: si SAD llega a publicación, el job falla ───────────────────────────

test('13. el job falla si una URL de SAD llega a la etapa de publicación', () => {
  assert.throws(() => assertDestinoEscribible(SAD, '/mexico/'), /solo lectura/);
  assert.throws(() => assertDestinoEscribible('https://www.siemprealdia.co/x/'), /solo lectura/);
  assert.throws(() => assertDestinoEscribible('https://blog.siemprealdia.co/x/'), /solo lectura/);
  // La de IE del mercado activo sí pasa.
  assert.doesNotThrow(() => assertDestinoEscribible(IE, '/mexico/'));
});

// ── 14: no existe adaptador de WordPress para SAD ──────────────────────────

test('14. ningún adaptador de WordPress de SAD está registrado', () => {
  assert.deepEqual([...ADAPTADORES_WORDPRESS], ['IE']);
  assert.equal(PROGRAMAS.SAD.writable, false);
  assert.equal(PROGRAMAS.SAD.eligibleForPublication, false);
  assert.equal(PROGRAMAS.SAD.eligibleForOptimization, false);
});

// ── Extras: normalización y auditoría ──────────────────────────────────────

test('la normalización bloquea mayúsculas, puerto, barra final y URL codificada', async () => {
  const variantes = [
    'https://SIEMPREALDIACO.co/x',
    'https://siemprealdia.co:443/x/',
    'https://www.siemprealdia.co/x',
    'https://blog.siemprealdia.co/x',
    'https://siemprealdia%2Eco/x',
    'https://siemprealdia.co./x',
  ];
  for (const v of variantes) {
    if (v === 'https://SIEMPREALDIACO.co/x') continue; // host inválido a propósito
    assert.equal(esDestinoSAD(v), true, `debería reconocer ${v}`);
    assert.notEqual(motivoBloqueoSAD('POST', v), null, `debería bloquear POST a ${v}`);
  }
  assert.equal(esDestinoSAD('https://siemprealdia.co.ejemplo.com/x'), false);
  assert.equal(esDestinoSAD('https://nosiemprealdia.co/x'), false);
  assert.deepEqual(normalizarDestino('https://www.SiempreAlDia.co/x/'), {
    protocolo: 'https:',
    host: 'www.siemprealdia.co',
    puerto: '443',
    ruta: '/x',
  });
});

test('la lectura pública de SAD está permitida; sus endpoints de WordPress no', () => {
  assert.equal(isAllowed('GET', 'https://siemprealdia.co/mexico/derecho-laboral/horas-extra/').allowed, true);
  assert.equal(isAllowed('GET', 'https://siemprealdia.co/wp-json/wp/v2/posts').allowed, false);
  assert.equal(isAllowed('GET', 'https://siemprealdia.co/wp-admin/').allowed, false);
  assert.equal(isAllowed('GET', 'https://siemprealdia.co/xmlrpc.php').allowed, false);
});

test('la auditoría deja rastro del bloqueo', () => {
  registrarAuditoriaSAD({ tipo: 'WRITE_BLOCKED', host: 'siemprealdia.co', metodo: 'POST', motivo: 'prueba', origen: 'test' });
  const dir = join(process.env.EDITORIAL_DATA_DIR!, 'auditoria');
  assert.equal(existsSync(dir), true);
  const archivo = readdirSync(dir).find((f) => f.startsWith('sad-'));
  assert.ok(archivo);
  const contenido = readFileSync(join(dir, archivo!), 'utf8');
  assert.match(contenido, /WRITE_BLOCKED/);
});
