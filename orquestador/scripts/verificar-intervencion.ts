#!/usr/bin/env node
/**
 * Verificación post-intervención sobre la página pública (con cache-bust).
 * Comprueba: enlaces oficiales, encabezados, cifras y año.
 */

import { readFileSync } from 'node:fs';

const file = process.argv[2] ?? 'final2.html';
const h = readFileSync(file, 'utf8');

const oficiales = [...new Set(
  [...h.matchAll(/href="(https?:\/\/(?:www\.)?(?:sat\.gob\.mx|gob\.mx)[^"]*)"/g)].map((m) => m[1]),
)];

const texto = h
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ');

const cifras = [...new Set(texto.match(/\$\s?[\d.,]+|\d+\s?%|\d{1,3}(?:[.,]\d{3})+\s?(?:pesos|MXN|mxn)/g) ?? [])];
const palabras = texto.split(/\s+/).filter(Boolean).length;

console.log(`archivo        : ${file} (${h.length} bytes)`);
console.log(`enlaces oficiales: ${oficiales.length}`);
oficiales.forEach((u) => console.log(`   ${u}`));
console.log(`sección de fuentes: ${/Fuentes oficiales de la Constancia/i.test(h) ? 'sí' : 'no'}`);
console.log(`H1: ${(h.match(/<h1/g) ?? []).length} · H2: ${(h.match(/<h2/g) ?? []).length} · H3: ${(h.match(/<h3/g) ?? []).length}`);
console.log(`lead magnet: ${/Recurso gratuito/i.test(h) ? 'sí' : 'no'}`);
console.log(`año 2026: ${/2026/.test(texto) ? 'sí' : 'no'} · año 2025: ${/2025/.test(texto) ? 'sí' : 'no'}`);
console.log(`cifras detectadas: ${cifras.length === 0 ? '(ninguna)' : cifras.slice(0, 12).join(' | ')}`);
console.log(`palabras visibles (aprox.): ${palabras}`);
