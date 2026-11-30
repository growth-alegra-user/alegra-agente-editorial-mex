#!/usr/bin/env node
/**
 * CARGA LOS HALLAZGOS DEL RADAR (Codex/Claude) EN EL CARRIL MANUAL.
 *
 * Los portales de Venezuela y Panamá no se pueden leer desde el servidor: la
 * Gaceta de Panamá sirve una página vacía que se pinta por JavaScript, y SENIAT y
 * MITRADEL devuelven 403. Así que el radar se ejecuta fuera (Codex) y su resultado
 * entra por aquí, con la misma forma que usa el motor: un JSONL por mercado.
 *
 * Uso:
 *   node scripts/radar-manual.ts --market=ve --archivo=hallazgos.json
 *   node scripts/radar-manual.ts --market=ve --archivo=hallazgos.json --reemplazar
 *
 * El archivo de entrada es un array (o {"items":[...]}) con objetos:
 *   { "url": "https://…", "titulo": "…", "resumen": "…", "fecha": "2026-12-01", "fuente": "Gaceta Oficial 43.500" }
 * Se acepta también { "texto": "titulo\nresumen" } como en el JSONL final.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../src/auth.ts';

type Entrada = { url?: string; titulo?: string; texto?: string; resumen?: string; fecha?: string; fuente?: string };

const args = process.argv.slice(2);
const get = (k: string): string | null => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.slice(k.length + 3) : null;
};

const mercado = get('market');
const archivo = get('archivo');
const reemplazar = args.includes('--reemplazar');

if (!mercado || !archivo) {
  console.error('faltan --market y --archivo. Ejemplo:\n  node scripts/radar-manual.ts --market=ve --archivo=hallazgos.json');
  process.exit(1);
}
if (!['mx', 'pa', 've'].includes(mercado)) {
  console.error(`mercado desconocido: ${mercado} (mx, pa, ve)`);
  process.exit(1);
}

const crudo = JSON.parse(readFileSync(archivo, 'utf8')) as Entrada[] | { items?: Entrada[] };
const items: Entrada[] = Array.isArray(crudo) ? crudo : (crudo.items ?? []);

const destino = join(ROOT, 'data', 'entrada', 'novedades', `${mercado}.jsonl`);
mkdirSync(join(ROOT, 'data', 'entrada', 'novedades'), { recursive: true });

const previas = existsSync(destino) && !reemplazar
  ? readFileSync(destino, 'utf8').split(/\r?\n/).filter((l) => l.trim() !== '' && !l.trim().startsWith('#'))
  : [];
const urlsPrevias = new Set(
  previas
    .map((l) => {
      try {
        return String((JSON.parse(l) as Entrada).url ?? '');
      } catch {
        return '';
      }
    })
    .filter(Boolean),
);

const nuevas: string[] = [];
let saltadas = 0;
for (const it of items) {
  const url = (it.url ?? '').trim();
  if (url === '') continue;
  if (urlsPrevias.has(url)) {
    saltadas += 1;
    continue;
  }
  const texto = (it.texto ?? [it.titulo ?? '', it.resumen ?? ''].filter(Boolean).join('\n')).trim();
  if (texto === '') continue;
  nuevas.push(
    JSON.stringify({
      url,
      texto,
      ...(it.fecha ? { fecha: it.fecha.trim() } : {}),
      ...(it.fuente ? { fuente: it.fuente.trim() } : {}),
    }),
  );
  urlsPrevias.add(url);
}

const cabecera = [
  '# Hallazgos del radar editorial para el carril manual.',
  '# Una línea por novedad: {"url","texto","fecha","fuente"}. Las líneas con # se ignoran.',
  `# Última carga: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${nuevas.length} nueva(s)`,
];

writeFileSync(destino, [...cabecera, ...previas, ...nuevas].join('\n') + '\n', 'utf8');

console.log(`${mercado.toUpperCase()}: ${nuevas.length} hallazgo(s) añadido(s)${saltadas > 0 ? `, ${saltadas} ya estaban` : ''}`);
console.log(`  ${destino.replace(ROOT, '')}`);
console.log('El próximo ciclo los evalúa como si los hubiera leído de la fuente oficial.');
