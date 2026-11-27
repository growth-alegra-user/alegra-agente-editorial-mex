import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluarPuertas } from '../src/drafts/puertas.ts';

const bueno = {
  h1: 'Cómo cambiar mi régimen fiscal en el SAT',
  metaTitulo: 'Cambiar régimen fiscal SAT 2026: pasos y requisitos',
  keyword: 'cambiar regimen fiscal sat',
  html: [
    '<h1>Cómo cambiar mi régimen fiscal en el SAT</h1>',
    '<p>Para cambiar tu régimen fiscal en el SAT necesitas tu RFC activo, la e.firma vigente y presentar el aviso de actualización de actividades económicas antes del 31 de enero. El trámite es gratuito y se hace en línea.</p>',
    '<table><tr><td>Régimen</td><td>Límite</td></tr></table>',
    '<p>Fuente: <a href="https://www.sat.gob.mx/consulta/12345/que-es-el-rfc">SAT</a></p>',
  ].join(''),
  secundarias: ['aviso de actualizacion'],
};

test('un artículo que cumple todas las puertas pasa', () => {
  const r = evaluarPuertas(bueno);
  assert.deepEqual(r.bloqueantes, []);
});

test('sin tabla, cálculo ni pasos no sale', () => {
  const r = evaluarPuertas({ ...bueno, html: bueno.html.replace('<table><tr><td>Régimen</td><td>Límite</td></tr></table>', '<p>Más texto sin datos.</p>') });
  assert.match(r.bloqueantes.join(' '), /tabla, cálculo ni pasos numerados/);
});

test('un cálculo pasa aunque no haya tabla', () => {
  const r = evaluarPuertas({
    ...bueno,
    html: bueno.html.replace('<table><tr><td>Régimen</td><td>Límite</td></tr></table>', '<p>El cálculo es 16 % de IVA sobre la base.</p>'),
  });
  assert.deepEqual(r.bloqueantes, []);
});

test('el H1 no puede repetir el meta título', () => {
  const r = evaluarPuertas({ ...bueno, metaTitulo: 'Cómo cambiar mi régimen fiscal en el SAT' });
  assert.match(r.bloqueantes.join(' '), /idénticos/);
});

test('dos H1 bloquean', () => {
  const r = evaluarPuertas({ ...bueno, html: bueno.html + '<h1>Otro título</h1>' });
  assert.match(r.bloqueantes.join(' '), /2 H1/);
});

test('el primer párrafo tiene que nombrar la keyword', () => {
  const r = evaluarPuertas({
    ...bueno,
    html: bueno.html.replace(/<p>Para cambiar[^<]*<\/p>/, '<p>Este artículo trata sobre trámites administrativos en general y otras cosas que no responden nada útil al lector que llega buscando ayuda concreta sobre su situación particular en el sistema.</p>'),
  });
  assert.match(r.bloqueantes.join(' '), /primer párrafo no responde/);
});

test('sin fuente externa no sale, y el propio blog no cuenta como fuente', () => {
  const r = evaluarPuertas({
    ...bueno,
    html: bueno.html.replace('https://www.sat.gob.mx/consulta/12345/que-es-el-rfc', 'https://blog.alegra.com/mexico/otro-articulo/'),
  });
  assert.match(r.bloqueantes.join(' '), /fuente externa/);
});

test('si el tema no tiene portal oficial en el catálogo, la referencia externa no bloquea', () => {
  const r = evaluarPuertas({
    ...bueno,
    html: bueno.html.replace('https://www.sat.gob.mx/consulta/12345/que-es-el-rfc', 'https://blog.alegra.com/mexico/otro-articulo/'),
    fuenteExternaOpcional: true,
  });
  assert.deepEqual(r.bloqueantes, []);
  assert.match(r.avisos.join(' '), /no tiene portal oficial/);
});

test('una secundaria ausente es aviso, no bloqueo', () => {
  const r = evaluarPuertas({ ...bueno, secundarias: ['aviso de actualizacion', 'resico 2026'] });
  assert.deepEqual(r.bloqueantes, []);
  assert.match(r.avisos.join(' '), /resico 2026/);
});

test('cada secundaria se exige en la sección que asignó el brief', () => {
  const html = [
    '<h1>Cómo cambiar mi régimen fiscal en el SAT</h1>',
    '<p>Para cambiar tu régimen fiscal en el SAT necesitas tu RFC activo, la e.firma vigente y presentar el aviso de actualización de actividades económicas antes del 31 de enero. El trámite es gratuito.</p>',
    '<h2>Requisitos para el cambio de régimen</h2>',
    '<p>Necesitas el aviso de actualización y la e.firma vigente para presentarlo en el portal.</p>',
    '<h2>Qué pasa con tus facturas</h2>',
    '<p>Los CFDI emitidos antes del cambio siguen siendo válidos.</p>',
    '<table><tr><td>Régimen</td><td>Límite</td></tr></table>',
    '<p>Fuente: <a href="https://www.sat.gob.mx/">SAT</a></p>',
  ].join('');

  const bien = evaluarPuertas({
    html,
    h1: 'Cómo cambiar mi régimen fiscal en el SAT',
    metaTitulo: 'Cambiar régimen fiscal SAT 2026: pasos y requisitos',
    keyword: 'cambiar regimen fiscal sat',
    asignaciones: [{ h2: 'Requisitos para el cambio de régimen', keywords: ['aviso de actualizacion'] }],
  });
  assert.deepEqual(bien.bloqueantes, []);

  // la misma keyword prometida en otra sección: no se publica
  const mal = evaluarPuertas({
    html,
    h1: 'Cómo cambiar mi régimen fiscal en el SAT',
    metaTitulo: 'Cambiar régimen fiscal SAT 2026: pasos y requisitos',
    keyword: 'cambiar regimen fiscal sat',
    asignaciones: [{ h2: 'Qué pasa con tus facturas', keywords: ['aviso de actualizacion'] }],
  });
  assert.match(mal.bloqueantes.join(' '), /aviso de actualizacion.*no aparece ni en el título/);

  // la keyword dentro del propio H2 cumple la sección aunque el cuerpo no la repita
  const enTitulo = evaluarPuertas({
    html,
    h1: 'Cómo cambiar mi régimen fiscal en el SAT',
    metaTitulo: 'Cambiar régimen fiscal SAT 2026: pasos y requisitos',
    keyword: 'cambiar regimen fiscal sat',
    asignaciones: [{ h2: 'Requisitos para el cambio de régimen', keywords: ['cambio de regimen'] }],
  });
  assert.deepEqual(enTitulo.bloqueantes, [], `bloqueantes: ${enTitulo.bloqueantes.join(' | ')}`);

  // sección que el brief pidió y no existe
  const sin = evaluarPuertas({
    html,
    h1: 'Cómo cambiar mi régimen fiscal en el SAT',
    metaTitulo: 'Cambiar régimen fiscal SAT 2026: pasos y requisitos',
    keyword: 'cambiar regimen fiscal sat',
    asignaciones: [{ h2: 'Costos y plazos del trámite', keywords: ['aviso de actualizacion'] }],
  });
  assert.match(sin.bloqueantes.join(' '), /falta la sección/);
});

test('una pieza nueva tiene que responder a la consulta que la justificó', () => {
  const html =
    '<h1>Factura electrónica en Panamá: cómo validar el RUC</h1>' +
    '<p>Validar una factura electrónica en Panamá exige cotejar el RUC del emisor y el CUFE en el SFEP, y revisar el flujo completo antes de emitir.</p>';
  const base = {
    html,
    h1: 'Factura electrónica en Panamá: cómo validar el RUC',
    metaTitulo: 'Factura electrónica en Panamá: cómo validar el RUC',
    keyword: 'factura electrónica en Panamá',
  };

  const sinObjetivo = evaluarPuertas({ ...base });
  assert.equal(
    sinObjetivo.bloqueantes.some((b) => b.includes('no responde a la consulta')),
    false,
    'sin consulta objetivo no se aplica',
  );

  const conObjetivo = evaluarPuertas({ ...base, consultaObjetivo: 'consultar rfc' });
  assert.ok(
    conObjetivo.bloqueantes.some((b) => b.includes('no responde a la consulta que lo justificó')),
    `bloqueantes: ${conObjetivo.bloqueantes.join(' | ')}`,
  );

  const coherente = evaluarPuertas({ ...base, consultaObjetivo: 'factura electronica panamá' });
  assert.equal(
    coherente.bloqueantes.some((b) => b.includes('no responde a la consulta')),
    false,
    'si el H1 responde a la consulta, no bloquea',
  );
});
