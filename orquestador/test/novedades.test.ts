/**
 * Radar de novedades: lo que entra, lo que se descarta y lo que nunca se toca.
 *
 * La regla que estas pruebas protegen: una novedad solo mueve una página cuando
 * hay fuente oficial, dato concreto que aparece en el texto y confianza alta.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  aplicarNovedades,
  consumirCreacion,
  datoVieneDeLaNovedad,
  dominioPermitido,
  esCambioNormativo,
  esRelevante,
  esTemaExcluido,
  fraseEstaEnElArticulo,
  leerManual,
  paginasCandidatas,
  parsearAsambleaVe,
  parsearDofDia,
  parsearGacetaParlamentaria,
  parsearGobMx,
  parsearRss,
  type ConfigNovedades,
  type Novedad,
  type RespuestaNovedad,
} from '../src/jobs/novedades.ts';
import type { PerfilUrl } from '../src/jobs/seleccion.ts';

const RSS = `<?xml version="1.0" encoding="ISO-8859-1" ?>
<rss version="2.0"><channel><title>DOF</title>
<item>
  <title>SECRETARIA DE HACIENDA Y CREDITO PUBLICO</title>
  <link><![CDATA[https://dof.gob.mx/nota_detalle.php?codigo=1&fecha=10/11/2026]]></link>
  <description><![CDATA[Nuevos requisitos para la constancia de situaci&oacute;n fiscal: el plazo de 30 d&iacute;as aplica desde noviembre.]]></description>
  <valueDate>10/11/2026</valueDate>
</item>
<item>
  <title>SECRETARIA DE MARINA</title>
  <link>https://dof.gob.mx/nota_detalle.php?codigo=2</link>
  <description>Concesi&oacute;n portuaria.</description>
  <valueDate>10/11/2026</valueDate>
</item>
</channel></rss>`;

const perfil = (url: string, query: string): PerfilUrl => ({
  url,
  market: 'mx',
  programa: 'IE',
  tipo: 'ARTICLE',
  intencion: 'empresarial',
  diasVentana: 90,
  consultas: [{ query, clicks: 40, impressions: 90_000, ctr: 0.0004, position: 9.4 }],
});

test('el RSS del DOF se lee con CDATA, entidades y fecha dd/mm/yyyy', () => {
  const items = parsearRss(RSS, 'DOF');
  assert.equal(items.length, 2);
  // El <title> del sumario es la dependencia; el título real está en la descripción.
  assert.match(items[0]!.titulo, /Nuevos requisitos para la constancia/i);
  assert.match(items[0]!.resumen, /situación fiscal/);
  assert.equal(items[0]!.fecha, '2026-11-10');
  assert.equal(items[0]!.url, 'https://dof.gob.mx/nota_detalle.php?codigo=1&fecha=10/11/2026');
});

test('el listado del SAT llega escapado y se desescapa', () => {
  const html = `<script>$("#prensa").append("<div><time datetime=\\"2026-11-09 10:29:00\\">09 de noviembre</time><span>Comunicado</span><h2>SAT cambia el plazo de la constancia fiscal</h2><a href=\\"/sat/prensa/constancia?idiom=es\\">Continuar leyendo</a></div>");</script>`;
  const items = parsearGobMx(html, 'SAT');
  assert.equal(items.length, 1);
  assert.equal(items[0]!.titulo, 'SAT cambia el plazo de la constancia fiscal');
  assert.equal(items[0]!.fecha, '2026-11-09');
  assert.equal(items[0]!.url, 'https://www.gob.mx/sat/prensa/constancia?idiom=es');
});

test('solo lo fiscal/normativo entra al radar', () => {
  const base = { fuente: 'SAT', url: 'https://www.gob.mx/x', fecha: null, resumen: '' };
  assert.equal(esRelevante({ ...base, titulo: 'Nuevo plazo para la constancia de situación fiscal' }), true);
  assert.equal(esRelevante({ ...base, titulo: 'Oficina móvil recorrerá 22 municipios' }), false);
});

test('un dominio ajeno no puede respaldar un override', () => {
  assert.equal(dominioPermitido('https://dof.gob.mx/nota.php', ['dof.gob.mx']), true);
  assert.equal(dominioPermitido('https://www.gob.mx/sat/prensa/x', ['gob.mx']), true);
  assert.equal(dominioPermitido('https://blog-fiscal.example/x', ['gob.mx']), false);
});

test('el dato tiene que aparecer en la novedad', () => {
  const n: Novedad = {
    fuente: 'DOF',
    titulo: 'Nuevos requisitos de la constancia',
    resumen: 'El plazo de 30 días aplica desde noviembre y el trámite sigue siendo gratuito.',
    url: 'https://dof.gob.mx/x',
    fecha: '2026-11-10',
  };
  assert.equal(datoVieneDeLaNovedad('el plazo de 30 días', n), true);
  assert.equal(datoVieneDeLaNovedad('el plazo de 15 días hábiles', n), true, 'comparte «plazo» y «días»');
  assert.equal(datoVieneDeLaNovedad('cuesta 450 pesos', n), false);
});

test('unir novedad y página: por consulta principal y por slug', () => {
  const n: Novedad = {
    fuente: 'DOF',
    titulo: 'Nuevos requisitos para la constancia de situación fiscal',
    resumen: 'Cambia el plazo del trámite.',
    url: 'https://dof.gob.mx/x',
    fecha: null,
  };
  const buena = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  const generica = perfil('https://blog.alegra.com/mexico/inteligencia-artificial-en-el-sat/', 'sat');
  const otra = perfil('https://blog.alegra.com/mexico/como-cambiar-mi-regimen-fiscal/', 'como cambiar mi regimen fiscal');
  const r = paginasCandidatas(n, [generica, otra, buena]);
  assert.ok(r.length >= 1);
  assert.equal(r[0]!.perfil.url, buena.url);
  assert.ok(!r.some((x) => x.perfil.url === generica.url), 'una consulta de una palabra no identifica nada');
});

const cfg: ConfigNovedades = {
  activo: true,
  dominios: ['dof.gob.mx'],
  maxPorDia: 3,
  maxDias: 30,
  maxLlamadas: 2,
  fuentes: [{ nombre: 'DOF', url: 'https://dof.gob.mx/sumario.xml', tipo: 'rss' }],
};

const respuesta = (o: Partial<RespuestaNovedad>): RespuestaNovedad => ({
  ok: true,
  pagina: null,
  dato: '',
  frase: '',
  cambio: '',
  confianza: 'alta',
  ...o,
});

const correr = async (
  dir: string,
  perfiles: PerfilUrl[],
  evaluar: () => RespuestaNovedad,
  fetchImpl: typeof fetch,
) =>
  aplicarNovedades({
    market: 'mx',
    perfiles,
    config: cfg,
    cachePath: join(dir, 'novedades.json'),
    hoy: new Date('2026-11-10T12:00:00Z'),
    offline: false,
    guardar: true,
    fetchImpl,
    leerArticulo: async () => '<h2>Constancia de situación fiscal</h2><p>El trámite tarda 15 días.</p>',
    evaluar: async () => evaluar(),
  });

const fetchRss = (async () =>
  new Response(RSS, { status: 200, headers: { 'content-type': 'text/xml' } })) as unknown as typeof fetch;

test('una contradicción con fuente oficial se convierte en override', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  const r = await correr(dir, [p], () => respuesta({
    pagina: p.url,
    frase: 'El trámite tarda 15 días',
    dato: 'el plazo de 30 días',
    cambio: 'donde dice 15 días debe decir 30',
  }), fetchRss);

  assert.equal(r.aplicadas.length, 1);
  assert.equal(p.override?.tipo, 'VERIFIED_ACCURACY_RISK');
  assert.equal(p.override?.fuenteOficial, 'https://dof.gob.mx/nota_detalle.php?codigo=1&fecha=10/11/2026');
  assert.match(p.override!.datoIncorrecto, /30 días/);

  const cache = JSON.parse(readFileSync(join(dir, 'novedades.json'), 'utf8'));
  assert.equal(Object.values(cache.overrides).length, 1, 'el override se guarda para los días siguientes');
  assert.equal((Object.values(cache.overrides)[0] as { url: string }).url, p.url.replace(/\/$/, ''));
});

test('confianza media o dato inventado no tocan la página', async () => {
  for (const respuestaMala of [
    () => respuesta({ pagina: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', dato: 'el plazo de 30 días', cambio: 'x', confianza: 'media' }),
    () => respuesta({ pagina: 'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', dato: 'cuesta 450 pesos', cambio: 'x' }),
    () => respuesta({ pagina: null }),
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'nov-'));
    const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
    const r = await correr(dir, [p], respuestaMala, fetchRss);
    assert.equal(r.aplicadas.length, 0);
    assert.equal(p.override, undefined);
  }
});

test('una frase que no está en el artículo no autoriza la corrección', async () => {
  // El caso real: una «reforma» genérica que el artículo no menciona hacía que el
  // modelo devolviera el texto de la novedad como «dato» y el agente reescribiera
  // una página sin contradicción demostrable.
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  const r = await correr(dir, [p], () => respuesta({
    pagina: p.url,
    frase: 'El RIF vence el 31 de diciembre de 2026',
    dato: 'el plazo de 30 días',
    cambio: 'x',
  }), fetchRss);
  assert.equal(r.aplicadas.length, 0);
  assert.equal(p.override, undefined);
});

test('lo confirmado se reaplica al día siguiente sin volver a llamar al modelo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  await correr(dir, [p], () => respuesta({ pagina: p.url, frase: 'El trámite tarda 15 días', dato: 'el plazo de 30 días', cambio: 'x' }), fetchRss);

  const p2 = perfil(p.url, 'constancia de situacion fiscal');
  let llamadas = 0;
  const r = await correr(
    dir,
    [p2],
    () => {
      llamadas += 1;
      return respuesta({ pagina: null });
    },
    fetchRss,
  );
  assert.equal(llamadas, 0, 'la noticia ya estaba vista');
  assert.equal(r.aplicadas.length, 1, 'el override sigue vigente');
  assert.equal(p2.override?.tipo, 'VERIFIED_ACCURACY_RISK');
});

test('sin fuente legible el radar es inactivo y no toca nada', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  const r = await aplicarNovedades({
    market: 've',
    perfiles: [p],
    config: { ...cfg, activo: false, motivo: 'SENIAT responde 403', fuentes: [] },
    cachePath: join(dir, 'novedades.json'),
    hoy: new Date('2026-11-10T12:00:00Z'),
    offline: false,
    leerArticulo: async () => null,
    evaluar: async () => respuesta({ pagina: null }),
    fetchImpl: fetchRss,
  });
  assert.equal(r.activo, false);
  assert.equal(r.aplicadas.length, 0);
  assert.equal(p.override, undefined);
});

// ── Artículo nuevo por novedad sin cobertura ────────────────────────────────

const RSS_NORMATIVO = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<item>
  <title>SECRETARIA DE HACIENDA Y CREDITO PUBLICO</title>
  <link>https://dof.gob.mx/nota_detalle.php?codigo=9&amp;fecha=10/11/2026</link>
  <description><![CDATA[Providencia: nuevas normas para la emisión de facturas electrónicas. Deroga el esquema anterior y fija un plazo de 90 días.]]></description>
  <valueDate>10/11/2026</valueDate>
</item>
</channel></rss>`;

test('solo un cambio normativo de fondo justifica artículo nuevo', () => {
  const base = { fuente: 'DOF', url: 'https://dof.gob.mx/x', fecha: null, resumen: '' };
  assert.equal(
    esCambioNormativo({ ...base, titulo: 'Providencia: nuevas normas de facturación electrónica', resumen: 'Deroga el esquema anterior y fija un plazo de 90 días.' }),
    true,
  );
  assert.equal(esCambioNormativo({ ...base, titulo: 'SAT llevará servicios gratuitos y sin cita a 24 estados' }), false);
  assert.equal(esCambioNormativo({ ...base, titulo: 'Invita SAT al Sorteo El Buen Fin 2026' }), false);
  assert.equal(
    esCambioNormativo({
      ...base,
      titulo: 'ORGANISMOS AUTONOMOS BANCO DE MEXICO',
      resumen: 'Tasa de interés interbancaria de equilibrio de fondeo a un día hábil bancario.',
    }),
    false,
    'la publicación diaria del Banxico no es una norma',
  );
});

test('la frase señalada tiene que estar literalmente en el artículo', () => {
  const extracto = '<h2>Constancia</h2><p>El trámite tarda 15 días y se hace en línea.</p>';
  assert.equal(fraseEstaEnElArticulo('El trámite tarda 15 días', extracto), true);
  assert.equal(fraseEstaEnElArticulo('El trámite tarda 30 días', extracto), false);
  assert.equal(fraseEstaEnElArticulo('corto', extracto), false);
});

test('el sumario de un día anterior se lee con su título real', () => {
  const html = `<table><tr><td>
    <a href="/nota_detalle.php?codigo=5803339&amp;fecha=10/11/2026" class="enlaces"> Sexto Addendum al T&iacute;tulo de Concesi&oacute;n para la Administraci&oacute;n Portuaria Integral </a>
  </td></tr><tr><td>
    <a href="/nota_detalle.php?codigo=5803341&amp;fecha=10/11/2026" class="enlaces"> Ley de Ingresos de la Federaci&oacute;n para el Ejercicio Fiscal 2027 </a>
  </td></tr></table>`;
  const items = parsearDofDia(html, 'DOF — Últimos días 2026-11-10');
  assert.equal(items.length, 2);
  assert.match(items[1]!.titulo, /Ley de Ingresos de la Federación para el Ejercicio Fiscal 2027/);
  assert.equal(items[1]!.url, 'https://dof.gob.mx/nota_detalle.php?codigo=5803341&fecha=10/11/2026');
  assert.equal(items[1]!.fecha, '2026-11-10');
});

test('la Gaceta Parlamentaria se lee por su índice y enlaza al ancla del día', () => {
  const html = `<a class="Seccion" href="#Acuerdos">Acuerdos</a><ul><li>
    <a class="Indice" href="#Acuerdo1"> De la junta directiva de la Comisión de Puntos Constitucionales, para informar sobre las iniciativas turnadas </a>
  </li></ul><a class="Seccion" href="#Iniciativas">Iniciativas</a><ul><li>
    <a class="Indice" href="#Iniciativa1"> Iniciativa con proyecto de decreto por el que se reforma la Ley del Impuesto sobre la Renta en materia de deducciones </a>
  </li></ul>`;
  const items = parsearGacetaParlamentaria(html, 'GP', '2026-11-11', 'https://gaceta.diputados.gob.mx/Gaceta/66/2026/nov/20261111.html');
  assert.equal(items.length, 2);
  assert.match(items[1]!.titulo, /Ley del Impuesto sobre la Renta/);
  assert.equal(items[1]!.url, 'https://gaceta.diputados.gob.mx/Gaceta/66/2026/nov/20261111.html#Iniciativa1');
  assert.equal(items[1]!.fecha, '2026-11-11');
});

test('las noticias de la Asamblea Nacional se leen con su fecha', () => {
  const html = `<div><a href="https://www.asambleanacional.gob.ve/noticias/aprueban-ley-de-impuesto"><h3 class="uk-card-title"><b>Aprueban ley de impuesto a las grandes transacciones</b></h3></a>
  <div><a href="https://www.asambleanacional.gob.ve/noticias/aprueban-ley-de-impuesto"><img src="x.jpg"></a><small>Fecha: 11/11/2026</small></div></div>`;
  const items = parsearAsambleaVe(html, 'Asamblea Nacional');
  assert.equal(items.length, 1);
  assert.match(items[0]!.titulo, /impuesto a las grandes transacciones/);
  assert.equal(items[0]!.fecha, '2026-11-11');
});

test('un tema excluido no se evalúa ni con modelo', () => {
  const base = { fuente: 'X', url: 'https://x', fecha: null };
  const patron = 'n[oó]mina|prestaciones sociales|utilidades (laborales|a los trabajadores)';
  assert.equal(esTemaExcluido({ ...base, titulo: 'Nuevo cálculo de prestaciones sociales', resumen: '' }, patron), true);
  assert.equal(esTemaExcluido({ ...base, titulo: 'Providencia sobre retenciones de IVA', resumen: '' }, patron), false);
  assert.equal(esTemaExcluido({ ...base, titulo: 'Nómina', resumen: '' }, undefined), false, 'sin patrón no excluye');
  assert.equal(esTemaExcluido({ ...base, titulo: 'cualquier cosa', resumen: '' }, '(['), true, 'un regex roto cierra la puerta');
});

test('sin página que la cubra, la novedad propone un artículo nuevo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  let propuestas = 0;
  const r = await aplicarNovedades({
    market: 'mx',
    perfiles: [p],
    config: { ...cfg, fuentes: [{ nombre: 'DOF', url: 'https://dof.gob.mx/sumario.xml', tipo: 'rss' }] },
    cachePath: join(dir, 'novedades.json'),
    hoy: new Date('2026-11-10T12:00:00Z'),
    offline: false,
    leerArticulo: async () => null,
    evaluar: async () => respuesta({ pagina: null }),
    proponer: async () => {
      propuestas += 1;
      return {
        ok: true,
        consulta: 'nuevas normas de facturacion electronica',
        titulo: 'Qué cambia con las nuevas normas de facturación electrónica',
        motivo: 'la autoridad derogó el esquema anterior y fijó 90 días',
        confianza: 'alta',
      };
    },
    fetchImpl: (async () => new Response(RSS_NORMATIVO, { status: 200 })) as unknown as typeof fetch,
  });
  assert.equal(propuestas, 1);
  assert.equal(r.creaciones.length, 1);
  assert.equal(r.creaciones[0]!.consulta, 'nuevas normas de facturacion electronica');
  assert.match(r.creaciones[0]!.fuente, /dof\.gob\.mx/);

  // Al día siguiente sigue disponible sin volver a preguntar.
  let otraVez = 0;
  const r2 = await aplicarNovedades({
    market: 'mx',
    perfiles: [p],
    config: { ...cfg, fuentes: [{ nombre: 'DOF', url: 'https://dof.gob.mx/sumario.xml', tipo: 'rss' }] },
    cachePath: join(dir, 'novedades.json'),
    hoy: new Date('2026-11-11T12:00:00Z'),
    offline: false,
    leerArticulo: async () => null,
    evaluar: async () => respuesta({ pagina: null }),
    proponer: async () => {
      otraVez += 1;
      return { ok: false, consulta: '', titulo: '', motivo: '', confianza: 'baja' };
    },
    fetchImpl: (async () => new Response(RSS_NORMATIVO, { status: 200 })) as unknown as typeof fetch,
  });
  assert.equal(otraVez, 0, 'la noticia ya estaba vista');
  assert.equal(r2.creaciones.length, 1, 'la propuesta sigue vigente');

  // Consumida, deja de ofrecerse.
  consumirCreacion(join(dir, 'novedades.json'), 'nuevas normas de facturacion electronica');
  const r3 = await aplicarNovedades({
    market: 'mx',
    perfiles: [p],
    config: { ...cfg, fuentes: [{ nombre: 'DOF', url: 'https://dof.gob.mx/sumario.xml', tipo: 'rss' }] },
    cachePath: join(dir, 'novedades.json'),
    hoy: new Date('2026-11-12T12:00:00Z'),
    offline: false,
    leerArticulo: async () => null,
    evaluar: async () => respuesta({ pagina: null }),
    fetchImpl: (async () => new Response(RSS_NORMATIVO, { status: 200 })) as unknown as typeof fetch,
  });
  assert.equal(r3.creaciones.length, 0);
});

test('una nota de servicios no gasta una propuesta de artículo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const rss = RSS_NORMATIVO.replace(
    'Providencia: nuevas normas para la emisión de facturas electrónicas. Deroga el esquema anterior y fija un plazo de 90 días.',
    'El SAT llevará servicios gratuitos y sin cita a 24 estados durante noviembre.',
  ).replace('SECRETARIA DE HACIENDA Y CREDITO PUBLICO', 'SAT llevará servicios gratuitos y sin cita');
  const p = perfil('https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/', 'constancia de situacion fiscal');
  let propuestas = 0;
  const r = await aplicarNovedades({
    market: 'mx',
    perfiles: [p],
    config: { ...cfg, fuentes: [{ nombre: 'SAT', url: 'https://www.gob.mx/sat/x', tipo: 'rss' }] },
    cachePath: join(dir, 'novedades.json'),
    hoy: new Date('2026-11-10T12:00:00Z'),
    offline: false,
    leerArticulo: async () => null,
    evaluar: async () => respuesta({ pagina: null }),
    proponer: async () => {
      propuestas += 1;
      return { ok: false, consulta: '', titulo: '', motivo: '', confianza: 'baja' };
    },
    fetchImpl: (async () => new Response(rss, { status: 200 })) as unknown as typeof fetch,
  });
  assert.equal(propuestas, 0);
  assert.equal(r.creaciones.length, 0);
});

const MANUAL = `# una línea por novedad
{"url":"https://www.gacetaoficial.gob.ve/gaceta/43484","texto":"Providencia SNAT/2026/00093: reforma del RIF en el SENIAT.\\nCambia el trámite de renovar el RIF y fija un plazo de 180 días para actualizar los datos."}
{"url":"","texto":"línea inválida sin enlace"}
`;

test('la entrada manual se lee: título de la primera línea y resto como resumen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const ruta = join(dir, 've.jsonl');
  writeFileSync(ruta, MANUAL, 'utf8');
  const items = leerManual(ruta);
  assert.equal(items.length, 1, 'la línea sin enlace se ignora');
  assert.match(items[0]!.titulo, /SNAT\/2026\/00093/);
  assert.match(items[0]!.resumen, /180 días/);
  assert.equal(items[0]!.fuente, 'Entrada manual');
});

test('una novedad manual con enlace oficial puede corregir una página de Venezuela', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const ruta = join(dir, 've.jsonl');
  writeFileSync(ruta, MANUAL, 'utf8');
  const p = perfil('https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat/', 'renovar rif seniat');
  const r = await aplicarNovedades({
    market: 've',
    perfiles: [p],
    config: {
      activo: true,
      dominios: ['gacetaoficial.gob.ve', 'seniat.gob.ve'],
      maxPorDia: 3,
      maxDias: 45,
      maxLlamadas: 2,
      fuentes: [],
    },
    cachePath: join(dir, 'novedades.json'),
    manualPath: ruta,
    hoy: new Date('2026-11-10T12:00:00Z'),
    offline: false,
    leerArticulo: async () => '<h2>Renovar el RIF</h2><p>El trámite se hace en el portal del SENIAT.</p>',
    evaluar: async () =>
      respuesta({
        pagina: 'https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat/',
        frase: 'El trámite se hace en el portal del SENIAT',
        dato: 'plazo de 180 días',
        cambio: 'el párrafo que dice que el RIF no tiene plazo',
      }),
    fetchImpl: fetchRss,
  });
  assert.equal(r.aplicadas.length, 1);
  assert.equal(p.override?.tipo, 'VERIFIED_ACCURACY_RISK');
  assert.match(p.override!.fuenteOficial, /gacetaoficial\.gob\.ve/);
});

test('una entrada manual con enlace no oficial se descarta', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nov-'));
  const ruta = join(dir, 've.jsonl');
  writeFileSync(
    ruta,
    `${JSON.stringify({ url: 'https://blog-fiscal.example/rif', texto: 'Providencia sobre el RIF con plazo de 180 días y reforma completa.' })}\n`,
    'utf8',
  );
  const p = perfil('https://blog.alegra.com/venezuela/como-renovar-o-actualizar-el-rif-en-seniat/', 'renovar rif seniat');
  const r = await aplicarNovedades({
    market: 've',
    perfiles: [p],
    config: { activo: true, dominios: ['gacetaoficial.gob.ve'], maxPorDia: 3, maxDias: 45, maxLlamadas: 2, fuentes: [] },
    cachePath: join(dir, 'novedades.json'),
    manualPath: ruta,
    hoy: new Date('2026-11-10T12:00:00Z'),
    offline: false,
    leerArticulo: async () => '<h2>RIF</h2><p>texto</p>',
    evaluar: async () => respuesta({ pagina: p.url, dato: 'plazo de 180 días', cambio: 'x' }),
    fetchImpl: fetchRss,
  });
  assert.equal(r.aplicadas.length, 0);
  assert.equal(p.override, undefined);
});
