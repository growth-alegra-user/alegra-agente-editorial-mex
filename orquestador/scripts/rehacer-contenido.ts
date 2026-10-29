#!/usr/bin/env node
/**
 * Rehace el contenido del borrador de la constancia aplicando el patrón visual
 * de los artículos de referencia:
 *
 *  - pasos numerados con maquetación inline (el grid se rompe en producción),
 *  - infografía original restaurada,
 *  - H3 intercalados dentro de las secciones (no solo en el FAQ),
 *  - caja de interlink a herramientas,
 *  - tabla comparativa de vías (activo diferencial).
 *
 * No toca WordPress: reescribe el HTML del borrador.
 */

import { readFileSync, writeFileSync } from 'node:fs';

const META = 'data/borradores/mx-mexico-constancia-de-situacion-fiscal.json';
const HTML = 'data/borradores/mx-mexico-constancia-de-situacion-fiscal.html';
const BACKUP = 'data/intervenciones/constancia-de-situacion-fiscal/antes-2026-10-29T17-04-51-123Z.html';

const meta = JSON.parse(readFileSync(META, 'utf8')) as {
  content: { sections: Array<{ component?: { type: string; items?: string[] } }> };
};

let html = readFileSync(HTML, 'utf8');

// 1. Pasos numerados: reemplazar cualquier bloque de pasos por la versión inline.
const pasos = meta.content.sections.find((s) => s.component?.type === 'steps')?.component?.items ?? [];
if (pasos.length > 0) {
  const li = pasos
    .map(
      (t, i) => `  <li style="margin:10px 0;padding:16px 18px;border:1px solid #dfe9ea;border-radius:12px;background:#ffffff;list-style:none;">
    <span style="display:inline-block;width:28px;height:28px;border-radius:50%;background:#06ecd0;color:#0c2334;font-weight:800;font-size:14px;text-align:center;line-height:28px;margin-right:10px;vertical-align:top;">${i + 1}</span><span style="color:#2b3b48;font-size:15px;line-height:1.7;">${t
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}</span>
  </li>`,
    )
    .join('\n');

  const nuevo = `<ol style="list-style:none;margin:26px 0;padding:0;">\n${li}\n</ol>`;
  const re = /<section style="margin:26px 0;">\s*<ol[\s\S]*?<\/ol>\s*<\/section>/;
  if (re.test(html)) {
    html = html.replace(re, nuevo);
    console.log(`pasos: reemplazados (${pasos.length} pasos, maquetación inline)`);
  }
}

// 2. Infografía original, tomada del respaldo.
const backup = readFileSync(BACKUP, 'utf8');
const figura = /<figure class="wp-block-image[\s\S]*?<\/figure>/.exec(backup)?.[0];

if (figura && !html.includes('infografia-revisa-constancia-fiscal')) {
  const tras = /(<h2>Requisitos para tramitar la Constancia de Situación Fiscal en el SAT<\/h2>)/;
  if (tras.test(html)) {
    html = html.replace(tras, `<figure class="wp-block-image size-full">${figura.replace(/<\/?figure[^>]*>/g, '')}</figure>\n\n$1`);
  } else {
    html = `${figura}\n\n${html}`;
  }
  console.log('infografía: restaurada');
}

// 3. H3 intercalados (contenido propio, sin cifras inventadas).
const h3 = [
  {
    tras: '<h2>Requisitos para tramitar la Constancia de Situación Fiscal en el SAT</h2>',
    bloque: `<h3>Si eres persona física</h3>
<p>Basta con identificarte en el portal del SAT por cualquiera de las vías habilitadas: contraseña, e.firma, SAT ID o atención por chat. No necesitas acudir a una oficina ni presentar papeles adicionales.</p>
<h3>Si tu empresa es persona moral</h3>
<p>La constancia se genera con los datos del representante legal. Si la empresa cambió de domicilio, de régimen o de actividades y esos cambios no están registrados, la constancia saldrá con la información anterior.</p>`,
  },
  {
    tras: '<h2>¿Cómo sacar la Constancia de Situación Fiscal sin contraseña?</h2>',
    bloque: `<h3>Por SAT ID</h3>
<p>El SAT ID permite identificarte sin contraseña ni e.firma, validando tu identidad con datos personales y un mecanismo de verificación. Es la vía más directa cuando no recuerdas la contraseña.</p>
<h3>Por atención en el chat del SAT</h3>
<p>El chat del SAT atiende por WhatsApp y permite solicitar el documento después de validar tu identidad. Conviene tener a mano tu RFC y un correo con el que puedas recibir el archivo.</p>`,
  },
  {
    tras: '<h2>Errores comunes al obtener la Constancia de Situación Fiscal y cómo solucionarlos</h2>',
    bloque: `<h3>La constancia sale con datos que ya corregiste</h3>
<p>Ocurre cuando la actualización se hizo en el portal pero no se confirmó el acuse. Espera a que el trámite aparezca como concluido antes de generar la constancia otra vez.</p>
<h3>El sistema no reconoce tu contraseña</h3>
<p>Las contraseñas del SAT caducan y también se bloquean por intentos fallidos. Si eso pasa, la alternativa es e.firma o SAT ID, sin necesidad de recuperar la contraseña primero.</p>`,
  },
];

let h3Agregados = 0;
for (const { tras, bloque } of h3) {
  if (!html.includes(tras)) continue;
  const siguiente = html.indexOf(tras) + tras.length;
  // Evitar duplicar si ya hay H3 justo después.
  if (html.slice(siguiente, siguiente + 60).includes('<h3>')) continue;
  html = html.replace(tras, `${tras}\n\n${bloque}`);
  h3Agregados += 1;
}
console.log(`H3 intercalados añadidos: ${h3Agregados}`);

// 4. Caja de interlink a herramientas, antes del cierre de Alegra.
if (!html.includes('/mexico/herramientas/')) {
  const caja = `<aside style="background-color:#18283F;padding:20px;border-radius:10px;margin:30px 0;">
  <p style="color:#ffffff;margin:0;font-size:16px;font-weight:600;">
    👉 Te puede interesar
    <a href="https://blog.alegra.com/mexico/herramientas/" style="color:#06ecd0;text-decoration:underline;font-weight:700;">Herramientas gratuitas para tu negocio</a>
  </p>
</aside>`;
  const ancla = '<h2>Cómo Alegra te ayuda a mantener tus datos fiscales al día</h2>';
  if (html.includes(ancla)) {
    html = html.replace(ancla, `${caja}\n\n${ancla}`);
    console.log('interlink a herramientas: añadido');
  }
}

// 5. Tabla comparativa de vías oficiales (activo diferencial frente al SERP).
if (!html.includes('SAT ID</td>')) {
  const tabla = `<h2>Comparativa: las vías oficiales para obtener la constancia</h2>
<figure style="margin:26px 0;overflow-x:auto;">
  <table style="width:100%;border-collapse:collapse;font-size:14.5px;">
    <thead>
      <tr style="background:#18283F;color:#ffffff;">
        <th style="padding:12px;text-align:left;">Vía</th>
        <th style="padding:12px;text-align:left;">Qué necesitas</th>
        <th style="padding:12px;text-align:left;">Cuándo conviene</th>
      </tr>
    </thead>
    <tbody>
      <tr style="border-bottom:1px solid #dfe9ea;"><td style="padding:12px;">Contraseña (CIEC)</td><td style="padding:12px;">RFC y contraseña vigente</td><td style="padding:12px;">Uso habitual, si la tienes a mano</td></tr>
      <tr style="border-bottom:1px solid #dfe9ea;"><td style="padding:12px;">e.firma</td><td style="padding:12px;">Archivo de firma y su contraseña</td><td style="padding:12px;">Empresas y trámites que ya usan firma</td></tr>
      <tr style="border-bottom:1px solid #dfe9ea;"><td style="padding:12px;">SAT ID</td><td style="padding:12px;">Datos personales para validar identidad</td><td style="padding:12px;">Cuando olvidaste la contraseña</td></tr>
      <tr style="border-bottom:1px solid #dfe9ea;"><td style="padding:12px;">Chat SAT (WhatsApp)</td><td style="padding:12px;">RFC y un correo para recibir el archivo</td><td style="padding:12px;">Si prefieres atención guiada</td></tr>
      <tr><td style="padding:12px;">Oficina del SAT</td><td style="padding:12px;">Identificación y cita</td><td style="padding:12px;">Último recurso, si nada de lo anterior funciona</td></tr>
    </tbody>
  </table>
</figure>`;
  const ancla2 = '<h2>Fuentes oficiales de la Constancia de Situación Fiscal</h2>';
  html = html.includes(ancla2) ? html.replace(ancla2, `${tabla}\n\n${ancla2}`) : `${html}\n\n${tabla}`;
  console.log('tabla comparativa: añadida');
}

writeFileSync(HTML, html, 'utf8');

const palabras = html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
console.log(`palabras: ${palabras} · H2: ${(html.match(/<h2/g) ?? []).length} · H3: ${(html.match(/<h3/g) ?? []).length}`);
console.log(`infografía: ${html.includes('infografia-revisa-constancia-fiscal') ? 'presente' : 'AUSENTE'}`);
console.log(`pasos inline: ${html.includes('vertical-align:top;">1</span>') ? 'sí' : 'no'}`);
