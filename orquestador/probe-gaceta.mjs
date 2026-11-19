import { parsearGacetaParlamentaria, esRelevante, esCambioNormativo } from './src/jobs/novedades.ts';

const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const hoy = new Date();
const d = new Date(hoy.getTime() - 6 * 3600000);
const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
const url = `https://gaceta.diputados.gob.mx/Gaceta/66/${d.getUTCFullYear()}/${meses[d.getUTCMonth()]}/${ymd}.html`;
const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120', Accept: 'text/html' } });
console.log('HTTP', res.status, url);
const html = await res.text();
const items = parsearGacetaParlamentaria(html, 'Gaceta', ymd, url);
console.log('items:', items.length);
for (const it of items.slice(0, 12)) console.log(` · [${esRelevante(it) ? 'REL' : '   '}] ${it.titulo.slice(0, 110)}`);
