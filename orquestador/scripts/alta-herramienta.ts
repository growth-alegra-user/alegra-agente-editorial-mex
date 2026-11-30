#!/usr/bin/env node
/**
 * Da de alta una herramienta en el catálogo del mercado.
 *
 * Es el otro extremo del backlog: el agente propone, tú construyes y publicas, y
 * aquí queda registrada para que el redactor la use como CTA en lugar de seguir
 * proponiéndola. Comprueba que la URL responde antes de anotarla: una herramienta
 * que devuelve 404 es peor que no tenerla.
 *
 * Uso:
 *   node scripts/alta-herramienta.ts --market=pa \
 *     --url=https://blog.alegra.com/panama/herramientas/calculadora-de-itbms/ \
 *     --name="Calculadora de ITBMS" --what="Calcula ITBMS cobrado y pagado" \
 *     --fit="itbms,impuestos,declaracion"
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../src/auth.ts';

const arg = (n: string): string | null => {
  const p = process.argv.find((a) => a.startsWith(`--${n}=`));
  return p ? p.slice(n.length + 3) : null;
};
const mercado = arg('market');
const url = arg('url');
const nombre = arg('name');
const que = arg('what') ?? '';
const fit = (arg('fit') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

if (!mercado || !url || !nombre) {
  console.error('faltan --market, --url o --name. Ver el comentario del archivo para el ejemplo completo.');
  process.exit(1);
}

const precio = ['mx', 'pa', 've'].includes(mercado);
if (!precio) {
  console.error(`mercado desconocido: ${mercado} (mx, pa, ve)`);
  process.exit(1);
}

// La URL tiene que existir de verdad, y del blog del mercado.
const permitido = `https://blog.alegra.com/${mercado === 'mx' ? 'mexico' : mercado === 'pa' ? 'panama' : 'venezuela'}/`;
if (!url.startsWith(permitido)) {
  console.error(`la URL debe empezar por ${permitido}`);
  process.exit(1);
}

const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126' }, redirect: 'follow' });
if (!res.ok) {
  console.error(`la URL responde HTTP ${res.status}: no se da de alta una herramienta rota.`);
  process.exit(1);
}

const archivo = join(ROOT, 'config', 'tools', `${mercado}.json`);
const actual = JSON.parse(readFileSync(archivo, 'utf8')) as Array<Record<string, unknown>>;
const id = (arg('id') ?? url.split('/').filter(Boolean).pop() ?? 'herramienta').toLowerCase().replace(/[^a-z0-9-]+/g, '-');

if (actual.some((t) => t.id === id || t.url === url)) {
  console.log(`ya estaba: ${id}`);
  process.exit(0);
}

actual.push({
  id,
  name: nombre,
  url,
  what: que,
  verifiedAt: new Date().toISOString().slice(0, 10),
  verifiedHttp: res.status,
  fitFor: fit,
});
writeFileSync(archivo, JSON.stringify(actual, null, 2), 'utf8');
console.log(`alta: ${id} → ${archivo.replace(ROOT, '')} (${actual.length} herramienta(s) en ${mercado.toUpperCase()})`);

// Cerrar el otro extremo del backlog: si el agente había propuesto esta misma
// herramienta, se marca como publicada. Si no, el aviso seguiría pidiéndola
// todas las mañanas después de que ya exista.
try {
  const rutaBacklog = join(ROOT, 'data', 'lead-magnets', `${mercado}.json`);
  if (existsSync(rutaBacklog)) {
    const propuestas = JSON.parse(readFileSync(rutaBacklog, 'utf8')) as Array<Record<string, unknown>>;
    const clave = (s: string): string =>
      s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const buscada = clave(nombre);
    const nueva = propuestas.map((p) =>
      typeof p.nombre === 'string' && clave(p.nombre) === buscada
        ? { ...p, publicada: new Date().toISOString().slice(0, 10), urlPublicada: url }
        : p,
    );
    if (JSON.stringify(nueva) !== JSON.stringify(propuestas)) {
      writeFileSync(rutaBacklog, JSON.stringify(nueva, null, 1), 'utf8');
      console.log(`backlog: la propuesta «${nombre}» queda marcada como publicada.`);
    }
  }
} catch (err) {
  console.log(`backlog: no se pudo actualizar (${(err as Error).message}). No afecta al alta.`);
}

console.log('Recuerda: commit y push para que el agente lo use en la próxima corrida.');
