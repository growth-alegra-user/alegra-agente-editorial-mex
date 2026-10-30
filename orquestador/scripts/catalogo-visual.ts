#!/usr/bin/env node
/**
 * Genera el catálogo visual de las entradas IE usando EXACTAMENTE los mismos
 * componentes que producen los artículos (`src/drafts/html.ts`).
 *
 * Si alguien cambia un componente, este catálogo cambia con él: no puede
 * desincronizarse, porque no hay una copia del HTML en ningún lado.
 *
 * Uso: node scripts/catalogo-visual.ts
 * Salida: docs/visual/catalogo.html
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/auth.ts';
import {
  cards, steps, table, notaImportante, interlink, tipAlegra, cta, resumen, leadMagnet, ficha,
} from '../src/drafts/html.ts';

const PALETA = [
  { hex: '#18283F', nombre: 'Azul marca', uso: 'títulos, cajas oscuras, lead magnet' },
  { hex: '#06ecd0', nombre: 'Aqua', uso: 'etiquetas, borde del TipAlegra' },
  { hex: '#B0EE44', nombre: 'Verde', uso: 'botones y borde de la nota oficial' },
  { hex: '#dfe9ea', nombre: 'Borde', uso: 'contorno de tarjetas y tablas' },
  { hex: '#2b3b48', nombre: 'Texto', uso: 'cuerpo del artículo' },
  { hex: '#eefaf6', nombre: 'Fondo tip', uso: 'caja del #TipAlegra' },
  { hex: '#f7fdef', nombre: 'Fondo nota', uso: 'caja de nota oficial' },
];

type Bloque = { nombre: string; cuando: string; html: string; nota?: string };

const bloques: Bloque[] = [
  {
    nombre: 'Ficha de datos clave',
    cuando:
      'OBLIGATORIA, después de la introducción y ANTES del primer H2. Es lo primero que ve quien llega del buscador.',
    html: ficha({
      title: 'La constancia de situación fiscal, en cuatro datos',
      tag: 'Dato clave',
      items: [
        { value: 'Gratis', label: 'El trámite no tiene costo' },
        { value: '10 min', label: 'Tiempo promedio en línea' },
        { value: '2 vías', label: 'Contraseña o e.firma' },
        { value: 'RFC', label: 'Único requisito para entrar', tone: 'amarillo' },
      ],
    }),
    nota: 'Sin verdes: azul de marca y acento aqua. El contenido va en cifras o datos citables, no en frases de relleno.',
  },
  {
    nombre: 'Dato clave (tarjetas)',
    cuando: 'Siempre. Abre el artículo con 3-4 cifras que se puedan citar.',
    html: cards([
      { title: '42 horas', text: 'Jornada máxima semanal vigente' },
      { title: '210 horas', text: 'Divisor mensual para calcular la hora' },
      { title: '8 horas', text: 'Máximo diario de la jornada ordinaria' },
      { title: '182 horas', text: 'Promedio real de trabajo al mes' },
    ]),
  },
  {
    nombre: 'Pasos numerados',
    cuando: 'Procesos. Inline-block, nunca grid: WordPress lo colapsa.',
    html: steps([
      'Entra al portal oficial con tu RFC y contraseña.',
      'Elige el régimen y verifica tu domicilio fiscal.',
      'Descarga el PDF y confirma que los datos estén vigentes.',
    ]),
  },
  {
    nombre: 'Tabla comparativa',
    cuando: 'Cuando hay comparación real de datos. Es activo diferencial.',
    html: table(
      ['Divisor', 'Jornada que lo origina', 'Estado'],
      [['220', '44 horas (anterior)', 'Derogado'], ['210', '42 horas (vigente)', 'Aplicable']],
    ),
  },
  {
    nombre: 'Nota oficial',
    cuando: 'Temas fiscales o legales. Siempre con enlace a la fuente.',
    html: notaImportante(
      'El trámite es gratuito y no requiere intermediarios. Cualquier cobro por sacar la constancia es un abuso.',
      'https://www.sat.gob.mx/',
      'SAT — Servicio de Administración Tributaria',
    ),
  },
  {
    nombre: 'Caja de interlink',
    cuando: 'Siempre, enlazando a otra entrada real del mismo mercado.',
    html: interlink(
      'https://blog.alegra.com/mexico/como-calcular-el-precio-de-venta/',
      'Cómo calcular el precio de venta de tu producto',
    ),
  },
  {
    nombre: '#TipAlegra',
    cuando: 'Solo si una funcionalidad real del producto resuelve el problema.',
    html: tipAlegra(
      'Factura desde el celular y el comprobante se valida ante el SAT al momento: sin capturar los datos dos veces.',
    ),
  },
  {
    nombre: 'En resumen',
    cuando: 'Siempre, y siempre al cierre. Nunca a mitad del texto.',
    html: resumen([
      'El divisor vigente es 210 horas, no 220.',
      'La jornada máxima es de 42 horas semanales.',
      'Liquidar con el divisor viejo expone a demandas laborales.',
      'El recargo nocturno empieza a las 19:00.',
    ]),
  },
  {
    nombre: 'Lead magnet',
    cuando: 'Siempre, pero solo apuntando a un activo que exista y responda 200.',
    html: leadMagnet({
      title: 'Calculadora de precio de venta',
      description: 'Mete tus costos y obtén el precio con margen, sin hacer cuentas a mano.',
      bullets: ['Calcula margen real', 'Incluye IVA', 'Descarga el resultado'],
      ctaText: 'Abrir la calculadora',
      url: 'https://www.alegra.com/mexico/herramientas/',
    }),
    nota: 'Si el activo no existe, se sustituye por una herramienta real o se construye antes. Nunca se deja la promesa con un enlace roto.',
  },
  {
    nombre: 'Botón de CTA suelto',
    cuando: 'Para un cierre intermedio. No se combina con el bloque de lead magnet.',
    html: cta('Probar Alegra gratis', 'https://www.alegra.com/mexico/'),
  },
];

const seccionPaleta = PALETA.map(
  (p) => `      <div class="swatch">
        <div class="chip" style="background:${p.hex}"></div>
        <div>
          <p class="hex">${p.hex}</p>
          <p class="nombre">${p.nombre}</p>
          <p class="uso">${p.uso}</p>
        </div>
      </div>`,
).join('\n');

const seccionBloques = bloques
  .map(
    (b) => `    <section class="bloque">
      <header class="bh">
        <h2>${b.nombre}</h2>
        <p class="cuando">${b.cuando}</p>
      </header>
      <div class="lienzo">${b.html}</div>
      ${b.nota ? `<p class="nota">⚠️ ${b.nota}</p>` : ''}
    </section>`,
  )
  .join('\n');

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Visual de las entradas — Inteligencia Empresarial</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&family=Lexend:wght@600;800&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#f8fafc;font-family:Inter,system-ui,sans-serif;color:#2b3b48;line-height:1.65}
  .wrap{max-width:880px;margin:0 auto;padding:44px 24px 80px}
  h1{font-family:Lexend,sans-serif;font-size:34px;color:#18283F;margin:0 0 6px}
  .sub{color:#5b6b7a;margin:0 0 34px;font-size:16px}
  h2{font-family:Lexend,sans-serif;font-size:20px;color:#18283F;margin:0 0 4px}
  .cuando{margin:0 0 14px;color:#5b6b7a;font-size:14px}
  .bloque{background:#fff;border:1px solid #dfe9ea;border-radius:18px;padding:22px 24px;margin-bottom:22px}
  .lienzo{padding:6px 0}
  .nota{margin:14px 0 0;font-size:13.5px;color:#8a5a00;background:#fff7e6;border-radius:10px;padding:10px 12px}
  .paleta{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:0 0 30px}
  .swatch{display:flex;gap:12px;align-items:flex-start;background:#fff;border:1px solid #dfe9ea;border-radius:12px;padding:12px}
  .chip{width:46px;height:46px;border-radius:10px;flex:0 0 auto;border:1px solid rgba(0,0,0,.08)}
  .hex{margin:0;font-weight:800;font-size:14px;color:#18283F}
  .nombre{margin:0;font-size:13px;color:#2b3b48}
  .uso{margin:0;font-size:12.5px;color:#7a8896}
  .orden{background:#fff;border:1px solid #dfe9ea;border-radius:18px;padding:20px 24px;margin-bottom:26px;font-size:14px}
  .orden code{display:block;white-space:pre;font-family:ui-monospace,Menlo,monospace;font-size:13px;color:#33424e;line-height:1.8}
  .pie{color:#7a8896;font-size:13px;margin-top:34px;border-top:1px solid #dfe9ea;padding-top:14px}
</style>
</head>
<body><div class="wrap">
  <h1>Visual de las entradas</h1>
  <p class="sub">Componentes reales que produce el agente. Generado desde <code>src/drafts/html.ts</code>: si el código cambia, esta página cambia con él.</p>

  <div class="orden">
    <h2>Orden del cuerpo</h2>
    <code>H1 → intro → dato clave → H2/H3 → pasos → tabla → nota oficial → interlink → #TipAlegra → FAQ → En resumen → lead magnet → fuentes oficiales</code>
  </div>

  <h2>Paleta</h2>
  <p class="cuando">Solo estos colores. El acento verde es para el botón, no para grandes masas.</p>
  <div class="paleta">
${seccionPaleta}
  </div>

  <h2>Componentes</h2>
  <p class="cuando">Cada uno con la regla de cuándo se usa.</p>
${seccionBloques}

  <p class="pie">Inteligencia Empresarial · documento generado automáticamente. No editar a mano: cambia el componente en el código y vuelve a generar.</p>
</div></body>
</html>`;

const dir = join(ROOT, 'docs', 'visual');
mkdirSync(dir, { recursive: true });
const out = join(dir, 'catalogo.html');
writeFileSync(out, html, 'utf8');

console.log(`catálogo escrito: ${out}`);
console.log(`componentes: ${bloques.length} · colores: ${PALETA.length} · ${Math.round(html.length / 1024)} KB`);
