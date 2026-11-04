/**
 * Tres pruebas simuladas de la ruta única de escritura del ciclo.
 * Cero llamadas a WordPress: los adaptadores son falsos.
 *
 *   node scripts/prueba-escritura-ciclo.ts
 */

import { escribirPublicacion, adaptadoresSimulados } from '../src/pipeline/publicacion.ts';
import type { Snapshot } from '../src/pipeline/escritura.ts';
import { inventarioActivos } from '../src/drafts/preservacion.ts';
import { construirPlanEdicion } from '../src/drafts/planEdicion.ts';

const rico = [
  '<h1>Validar factura electrónica en Panamá</h1>',
  '<p>El CUFE es el código único de la factura electrónica y permite verificarla ante la DGI. Aplica a los contribuyentes obligados a facturar.</p>',
  '<table><tr><th>Dato</th><th>CUFE</th><th>CAFE</th></tr><tr><td>Uso</td><td>identifica</td><td>autoriza</td></tr></table>',
  '<div class="prevalidador"><input/><button>Validar</button></div>',
  '<p>Fuente: <a href="https://dgi.mef.gob.pa/servicios">DGI</a></p>',
  '<ol><li>Entra al portal</li><li>Copia el CUFE</li><li>Verifica</li></ol>',
  '<h2>Preguntas frecuentes</h2><h3>¿Caduca?</h3><p>No caduca.</p>',
  '<a href="https://blog.alegra.com/panama/factura-electronica/">interna</a>',
  '<a href="https://blog.alegra.com/panama/dgi/">interna dos</a>',
].join('\n');

const mejorado = `${rico}\n<p>Vigencia 2026: el plazo de validación es de 24 horas.</p>`;

const snap = (p: Partial<Snapshot> = {}): Snapshot => ({
  postId: 228814,
  url: 'https://blog.alegra.com/panama/validar-factura-electronica-en-panama/',
  slug: 'validar-factura-electronica-en-panama',
  status: 'publish',
  title: 'Validar factura electrónica en Panamá paso a paso',
  html: rico,
  modifiedGmt: '2026-11-03T10:00:00',
  ...p,
});

const notificaciones: string[] = [];

async function correr(nombre: string, args: Parameters<typeof escribirPublicacion>[0], cuenta: { escrituras: number; notificaciones: number }) {
  const r = await escribirPublicacion(args);
  const fila = {
    prueba: nombre,
    estado: r.estado,
    ok: r.ok,
    escrituras: r.metricas.escrituras,
    lecturas: r.metricas.lecturas,
    restauraciones: r.metricas.restauraciones,
    notificaciones: r.metricas.notificaciones,
    detalle: r.detalle.slice(0, 2),
  };
  console.log(JSON.stringify(fila));
  return r;
}

// 1. Artículo nuevo
const nuevoAntes = snap({ postId: 0, slug: 'guia-cufe-panama', html: '', title: '', url: '' });
const f1 = adaptadoresSimulados({ escenario: 'ok', antes: nuevoAntes, html: mejorado, titulo: 'Guía CUFE para empresas' });
const r1 = await correr(
  '1 · artículo nuevo',
  { slug: 'guia-cufe-panama', postTypes: ['posts'], modo: 'nuevo', html: mejorado, titulo: 'Guía CUFE para empresas', campos: { titulo: 'Guía CUFE para empresas' }, notificar: async (t) => { notificaciones.push(t); }, simular: { escenario: 'ok', antes: nuevoAntes } },
  f1.cuenta,
);

// 2. Optimización con plan
const plan = construirPlanEdicion({ activos: inventarioActivos(rico), brechas: [] });
const f2 = adaptadoresSimulados({ escenario: 'ok', antes: snap(), html: mejorado, titulo: snap().title });
const r2 = await correr(
  '2 · optimización',
  { slug: snap().slug, postTypes: ['posts'], modo: 'intervencion', live: snap(), html: mejorado, titulo: snap().title, campos: { titulo: snap().title }, plan, notificar: async (t) => { notificaciones.push(t); }, simular: { escenario: 'ok', antes: snap() } },
  f2.cuenta,
);

// 3. Publicación que falla el postflight
const f3 = adaptadoresSimulados({ escenario: 'postflight_fail', antes: snap(), html: mejorado, titulo: snap().title });
const r3 = await correr(
  '3 · postflight falla',
  { slug: snap().slug, postTypes: ['posts'], modo: 'intervencion', live: snap(), html: mejorado, titulo: snap().title, campos: { titulo: snap().title }, plan, notificar: async (t) => { notificaciones.push(t); }, simular: { escenario: 'postflight_fail', antes: snap() } },
  f3.cuenta,
);

console.log('\nRESUMEN');
console.log(`ruta única: ${r1.estado === 'POSTFLIGHT_PASS' && r2.estado === 'POSTFLIGHT_PASS' ? 'sí' : 'revisar'}`);
console.log(`éxito solo con PASS: ${r3.ok === false ? 'sí' : 'NO'}`);
console.log(`sin notificación en fallo: ${f3.cuenta.notificaciones === 0 ? 'sí' : 'NO'}`);
console.log(`restauración tras fallo: ${r3.estado === 'RESTORE_PASS' ? 'sí' : r3.estado}`);
console.log(`escrituras reales en WordPress: 0`);
