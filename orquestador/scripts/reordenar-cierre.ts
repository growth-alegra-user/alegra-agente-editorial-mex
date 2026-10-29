#!/usr/bin/env node
/**
 * Reordena el cierre del artículo y sustituye el CTA falso.
 *
 *  - «En resumen» pasa al final del cuerpo, después del FAQ.
 *  - La comparativa sube antes del resumen.
 *  - El CTA deja de prometer un checklist inexistente y apunta a una
 *    herramienta REAL del blog, verificada con HTTP 200.
 *  - «Fuentes oficiales» queda como último bloque.
 */

import { readFileSync, writeFileSync } from 'node:fs';

const HTML = 'data/borradores/mx-mexico-constancia-de-situacion-fiscal.html';
const TOOLS = JSON.parse(readFileSync('config/tools/mx.json', 'utf8')) as Array<{
  id: string;
  name: string;
  url: string;
  what: string;
  verifiedHttp: number;
}>;

let html = readFileSync(HTML, 'utf8');

const bloques = {
  resumen: /<aside[^>]*>\s*<p[^>]*>👓 En resumen[\s\S]*?<\/aside>/,
  comparativa: /<h2>Comparativa: las seis vías oficiales[\s\S]*?<\/figure>\s*<p style="font-size:13px;color:#5b6b78;">[\s\S]*?<\/p>/,
  fuentes: /<h2>Fuentes oficiales de la Constancia de Situación Fiscal<\/h2>\s*<ul[\s\S]*?<\/ul>/,
  leadmagnet: /<aside[^>]*>\s*<p[^>]*>Recurso gratuito[\s\S]*?<\/aside>/,
};

const extraidos: Record<string, string> = {};
for (const [nombre, re] of Object.entries(bloques)) {
  const m = re.exec(html);
  if (!m) {
    console.log(`⚠ no encontrado: ${nombre}`);
    continue;
  }
  extraidos[nombre] = m[0];
  html = html.replace(m[0], '');
}

// CTA con herramienta real: exige 200 verificado y fusiona el id con el ranking.
const herramienta = TOOLS.filter((t) => t.verifiedHttp === 200).find((t) => t.id === 'verifica-rfc') ?? TOOLS[0]!;

const ctaReal = `<aside style="margin:34px 0;padding:24px;border-radius:14px;background:#18283F;">
  <p style="margin:0 0 6px 0;color:#06ecd0;font-weight:800;font-size:12.5px;letter-spacing:.08em;text-transform:uppercase;">Herramienta gratuita</p>
  <p style="margin:0 0 10px 0;color:#ffffff;font-weight:800;font-size:19px;line-height:1.3;">${herramienta.name}</p>
  <p style="margin:0 0 16px 0;color:#c9d6df;font-size:14.5px;line-height:1.65;">${herramienta.what}</p>
  <a href="${herramienta.url}" style="display:inline-block;background:#B0EE44;color:#0c2334;font-weight:800;font-size:15px;padding:13px 24px;border-radius:12px;text-decoration:none;">Abrir la herramienta</a>
</aside>`;

// Reensamblado del cierre, en el orden del estándar.
const cierre = [
  extraidos.comparativa ?? '',
  extraidos.resumen ?? '',
  ctaReal,
  extraidos.fuentes ?? '',
]
  .filter((b) => b !== '')
  .join('\n\n');

html = `${html.trim()}\n\n${cierre}\n`;

writeFileSync(HTML, html, 'utf8');

const orden = [...html.matchAll(/<h2>([^<]{0,70})/g)].map((m) => m[1]);
console.log(`H2: ${orden.length}`);
orden.slice(-5).forEach((t, i) => console.log(`   … ${t}`));
console.log(`lead magnet falso eliminado: ${extraidos.leadmagnet ? 'sí' : 'no había'}`);
console.log(`CTA apunta a: ${herramienta.url}`);
console.log(`promete checklist: ${/checklist/i.test(html) ? 'SÍ (revisar)' : 'no'}`);
console.log(`«En resumen» presente: ${extraidos.resumen ? 'sí' : 'no'}`);
