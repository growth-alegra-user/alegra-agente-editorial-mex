import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  avisoSinAccion,
  avisoTrabajo,
  fechaCorta,
  semaforo,
  type DatosTrabajo,
} from '../src/notify/aviso.ts';

const base: DatosTrabajo = {
  mercado: 'mx',
  resultado: 'publicado',
  esNuevo: false,
  titulo: 'Qué es la homoclave del RFC en México (2026)',
  slug: 'que-es-la-homoclave-rfc',
  url: 'https://blog.alegra.com/mexico/que-es-la-homoclave-rfc/',
  editUrl: 'https://blog.alegra.com/mexico/wp-admin/post.php?post=123&action=edit',
  alcance: 'MINIMAL',
  cambio: 'Título SEO y meta descripción; el cuerpo y la portada no se tocaron.',
  porque: {
    cola: 'Cola 1 · Intervenir · urgencia ALTA',
    consulta: 'rfc con homoclave',
    impresiones: 34_480,
    ctr: 0.0011,
    posicion: 9.9,
    potencial: 2_100,
    motivo: 'el fragmento está hundido: CTR 0.11 % frente a 2.00 % esperado para la posición 9.9',
  },
  calidad: {
    criticos: { pasan: 5, total: 5 },
    importantes: { pasan: 10, total: 10 },
    seo: 82,
    aeo: 75,
    palabras: 1_840,
    faqs: 5,
  },
  fuentes: ['SAT', 'DOF'],
  rankMath: {
    escrito: true,
    titulo: 'Homoclave del RFC 2026: qué es y dónde encontrarla',
    descripcion: 'La homoclave son los últimos 3 caracteres de tu RFC. Aquí ves dónde encontrarla y qué pasa si está mal.',
    keyword: 'rfc con homoclave',
  },
  etiquetas: [108, 115, 134],
  categoria: 'Fiscal',
  error: null,
  tokens: { entrada: 10_100, salida: 2_240, razonamiento: 0 },
  tarea: 'mx::intervencion::rfc-con-homoclave',
  cuando: new Date('2026-11-11T06:21:00'),
  pipeline: 'pipeline IE MX',
};

test('el aviso de una intervención dice qué se hizo, sobre qué URL y con qué calidad', () => {
  const t = avisoTrabajo(base);
  assert.match(t, /^IE MX · Artículo actualizado en vivo/);
  assert.match(t, /Slug: que-es-la-homoclave-rfc/);
  assert.match(t, /Estado: PUBLICADO — el cambio ya está en la URL de siempre/);
  assert.match(t, /Semáforo QA: 🟢 VERDE/);
  assert.match(t, /Por qué este artículo y no otro:/);
  assert.match(t, /34,480 impresiones · CTR 0\.11 % · pos 9\.9 · potencial ≈ 2,100 clics\/mes/);
  assert.match(t, /Control de calidad: 5\/5 críticos · 10\/10 importantes · SEO 82\/100 · AEO 75\/100/);
  assert.match(t, /sin URL nueva/);
  assert.match(t, /Fuentes oficiales: SAT · DOF/);
  assert.match(t, /Editar: https:\/\/blog\.alegra\.com\/mexico\/wp-admin\/post\.php\?post=123&action=edit/);
  assert.match(t, /Título SEO: Homoclave del RFC 2026/);
  assert.match(t, /Focus keyword: rfc con homoclave/);
  assert.match(t, /Etiquetas \(IDs\): 108, 115, 134/);
  assert.match(t, /11\/11\/2026 06:21 · pipeline IE MX · tarea mx::intervencion::rfc-con-homoclave/);
  assert.match(t, /Tokens: 12,340/);
});

test('sin fuente oficial verificada el semáforo es amarillo y lo dice', () => {
  const t = avisoTrabajo({ ...base, fuentes: [] });
  assert.match(t, /Semáforo QA: 🟡 AMARILLO — publicado, pero sin fuente oficial verificada/);
  assert.doesNotMatch(t, /Fuentes oficiales:/);
});

test('un bloqueante o un fallo pinta rojo', () => {
  assert.equal(
    semaforo({ resultado: 'publicado', criticos: { pasan: 4, total: 5 }, importantes: { pasan: 10, total: 10 }, fuentes: ['SAT'] }).nivel,
    'rojo',
  );
  const t = avisoTrabajo({
    ...base,
    resultado: 'fallo',
    error: 'regresión editorial: TABLA_PERDIDA. No se escribió nada.',
    editUrl: null,
  });
  assert.match(t, /^IE MX · No se publicó/);
  assert.match(t, /Estado: NO PUBLICADO — regresión editorial/);
  assert.match(t, /Semáforo QA: 🔴 ROJO/);
  assert.doesNotMatch(t, /SEO en Rank Math/);
});

test('un artículo nuevo no finge ser una actualización', () => {
  const t = avisoTrabajo({ ...base, esNuevo: true, resultado: 'publicado', porque: { ...base.porque, impresiones: 0 } });
  assert.match(t, /^IE MX · Artículo nuevo publicado/);
  assert.match(t, /Estado: PUBLICADO — URL nueva/);
  assert.match(t, /Artículo nuevo de 1,840 palabras/);
  assert.doesNotMatch(t, /GSC:/);
});

test('el aviso sin acción dice por qué no se tocó nada y qué queda', () => {
  const t = avisoSinAccion({
    mercado: 'mx',
    titulo: 'Qué es la homoclave del RFC en México (2026)',
    motivo: 'La consulta ganadora está sana y ninguna otra del mercado deja hipótesis verificable.',
    url: 'https://blog.alegra.com/mexico/que-es-la-homoclave-rfc/',
    consulta: 'rfc con homoclave',
    embudo: 'INTERVENIR',
    pendientes: ['· /mexico/constancia-de-situacion-fiscal — 1,662 clics/mes recuperables: lista para intervenir'],
    novedades: ['22 titulares revisados, ninguno contradice lo publicado'],
    tokens: 0,
    tarea: 'mx::intervencion::rfc-con-homoclave',
    cuando: new Date('2026-11-11T06:21:00'),
    pipeline: 'pipeline IE MX',
  });
  assert.match(t, /^IE MX · Sin acción/);
  assert.match(t, /Qué queda por hacer:/);
  assert.match(t, /Novedades oficiales:/);
  assert.match(t, /Tokens: 0/);
  assert.match(t, /11\/11\/2026 06:21 · pipeline IE MX/);
});

test('la fecha del pie es la del reloj, no la de publicación', () => {
  assert.equal(fechaCorta(new Date('2026-03-05T09:07:00')), '05/03/2026 09:07');
});

test('sin potencial calculado el aviso no anuncia clics que no existen', () => {
  // Caso real: un artículo nuevo salió con «potencial ≈ 48,226 clics/mes» porque
  // las impresiones se metían en el campo del potencial. Con CTR 0,09 % y
  // posición 10,7 eso son ~480 clics, no 48.226.
  const t = avisoTrabajo({
    ...base,
    esNuevo: true,
    porque: { ...base.porque, impresiones: 48_226, ctr: 0.0009, posicion: 10.7, potencial: 0 },
  });
  assert.match(t, /48,226 impresiones/);
  assert.doesNotMatch(t, /potencial ≈/);
});

test('con potencial calculado el aviso lo anuncia en clics recuperables', () => {
  const t = avisoTrabajo({ ...base, porque: { ...base.porque, potencial: 439 } });
  assert.match(t, /potencial ≈ 439 clics\/mes/);
});

test('el aviso dice cuando la URL no muestra lo publicado', () => {
  const t = avisoTrabajo({
    ...base,
    postflight: { ok: false, estadoHttp: 200, errores: ['la página está en noindex (robots: noindex, nofollow)'], avisos: [] },
  });
  assert.match(t, /La URL no muestra lo que se publicó/);
  assert.match(t, /noindex/);
});

test('el aviso confirma cuando la URL coincide, y dice las diferencias menores', () => {
  const t = avisoTrabajo({
    ...base,
    postflight: { ok: true, estadoHttp: 200, errores: [], avisos: ['la página no declara canonical'] },
  });
  assert.match(t, /Revisado en la URL/);
  assert.match(t, /no declara canonical/);
});

test('sin postflight el aviso no inventa una verificación', () => {
  const t = avisoTrabajo(base);
  assert.doesNotMatch(t, /Revisado en la URL/);
  assert.doesNotMatch(t, /La URL no muestra/);
});
