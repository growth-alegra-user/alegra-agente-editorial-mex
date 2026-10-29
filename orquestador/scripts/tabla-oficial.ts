#!/usr/bin/env node
/**
 * Tabla de vías oficiales para obtener la CSF, basada en el comunicado del SAT
 * (gob.mx, 8 de mayo de 2025) consultado el 29 de octubre de 2026.
 *
 * Añade además la caja de «dato clave» y la nota oficial sobre la facturación,
 * que es el dato que la competencia usa como diferenciador.
 */

import { readFileSync, writeFileSync } from 'node:fs';

const HTML = 'data/borradores/mx-mexico-constancia-de-situacion-fiscal.html';
let html = readFileSync(HTML, 'utf8');

const FUENTE = 'https://www.gob.mx/sat/prensa/constancia-de-situacion-fiscal-tramite-gratuito-que-se-expide-facilmente-022-2025';

// 1. Caja de dato clave (patrón del artículo de referencia de Colombia).
const datoClave = `<section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:26px 0;">
  <article style="padding:16px 18px;border:1px solid #dfe9ea;border-radius:14px;background:#ffffff;text-align:center;">
    <p style="margin:0;color:#18283F;font-weight:800;font-size:26px;line-height:1.2;">6</p>
    <p style="margin:6px 0 0 0;color:#2b3b48;font-size:13px;line-height:1.45;">vías oficiales para obtenerla</p>
  </article>
  <article style="padding:16px 18px;border:1px solid #dfe9ea;border-radius:14px;background:#ffffff;text-align:center;">
    <p style="margin:0;color:#18283F;font-weight:800;font-size:26px;line-height:1.2;">$0</p>
    <p style="margin:6px 0 0 0;color:#2b3b48;font-size:13px;line-height:1.45;">costo del trámite ante el SAT</p>
  </article>
  <article style="padding:16px 18px;border:1px solid #dfe9ea;border-radius:14px;background:#ffffff;text-align:center;">
    <p style="margin:0;color:#18283F;font-weight:800;font-size:26px;line-height:1.2;">161</p>
    <p style="margin:6px 0 0 0;color:#2b3b48;font-size:13px;line-height:1.45;">oficinas del SAT en el país</p>
  </article>
  <article style="padding:16px 18px;border:1px solid #dfe9ea;border-radius:14px;background:#ffffff;text-align:center;">
    <p style="margin:0;color:#18283F;font-weight:800;font-size:26px;line-height:1.2;">CIF</p>
    <p style="margin:6px 0 0 0;color:#2b3b48;font-size:13px;line-height:1.45;">incluye código QR de identificación</p>
  </article>
</section>`;

if (!html.includes('vías oficiales para obtenerla')) {
  const ancla = '<h2>¿Qué es la Constancia de Situación Fiscal y para qué sirve?</h2>';
  html = html.includes(ancla) ? html.replace(ancla, `${datoClave}\n\n${ancla}`) : `${datoClave}\n\n${html}`;
  console.log('caja de dato clave: añadida');
}

// 2. Tabla oficial de vías (reemplaza la anterior).
const filas: Array<[string, string, string]> = [
  ['Portal del SAT', 'RFC y contraseña, o e.firma vigente', 'La vía habitual si tienes tus credenciales a mano'],
  ['App SAT Móvil', 'RFC y contraseña', 'Consulta rápida desde el teléfono'],
  ['App SAT ID', 'RFC, correo, número celular, identificación oficial y firma de solicitud', 'Cuando olvidaste la contraseña o no tienes e.firma'],
  ['Chat uno a uno', 'Formulario del botón «Cédula de Identificación Fiscal»', 'Si prefieres atención guiada sin salir de casa'],
  ['Oficina Virtual', 'Cita en el módulo Oficina Virtual e identificación oficial digitalizada', 'Si necesitas que te atiendan en línea con cita'],
  ['Oficina del SAT', 'Identificación oficial, sin cita previa', 'Si ninguna vía remota te funcionó'],
];

const trs = filas
  .map(
    ([via, req, cuando]) =>
      `      <tr style="border-bottom:1px solid #dfe9ea;"><td style="padding:12px;font-weight:600;">${via}</td><td style="padding:12px;">${req}</td><td style="padding:12px;">${cuando}</td></tr>`,
  )
  .join('\n');

const tabla = `<h2>Comparativa: las seis vías oficiales para obtener la constancia</h2>
<p>El SAT reconoce seis formas de expedir la constancia. La diferencia entre ellas no es el resultado —el documento es el mismo— sino <strong>qué credencial tienes disponible</strong> y cuánto tiempo quieres invertir.</p>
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
${trs}
    </tbody>
  </table>
</figure>
<p style="font-size:13px;color:#5b6b78;">Información tomada del comunicado del SAT «Constancia de Situación Fiscal, trámite gratuito que se expide fácilmente» (8 de mayo de 2025), consultado el 29 de octubre de 2026. <a href="${FUENTE}" target="_blank" rel="noopener" style="color:#0066cc;">Ver fuente oficial</a>.</p>`;

const reTabla = /<h2>Comparativa: las vías oficiales[\s\S]*?<\/figure>/;
if (reTabla.test(html)) {
  html = html.replace(reTabla, tabla);
  console.log('tabla: reemplazada por la versión oficial (6 vías)');
} else if (!html.includes('seis vías oficiales')) {
  const ancla2 = '<h2>Fuentes oficiales de la Constancia de Situación Fiscal</h2>';
  html = html.includes(ancla2) ? html.replace(ancla2, `${tabla}\n\n${ancla2}`) : `${html}\n\n${tabla}`;
  console.log('tabla: añadida');
}

// 3. Nota oficial sobre la facturación (dato diferencial del SERP).
if (!html.includes('no es obligatorio')) {
  const nota = `<aside style="margin:26px 0;padding:20px 24px;border-left:5px solid #B0EE44;border-radius:0 13px 13px 0;background:#f7fdef;">
  <p style="margin:0 0 8px 0;color:#18283F;font-weight:800;font-size:15.5px;">⚠️ Nota importante</p>
  <p style="margin:0;color:#2b3b48;font-size:15px;line-height:1.75;">El SAT precisa que <strong>no es obligatorio entregar la constancia para solicitar la expedición de facturas o comprobantes de nómina</strong>. Si un cliente o proveedor te la exige como requisito para facturar, ese requisito no viene de la autoridad fiscal.</p>
  <p style="margin:10px 0 0 0;font-size:13px;"><a href="${FUENTE}" target="_blank" rel="noopener" style="color:#0c2334;text-decoration:underline;">📖 Comunicado del SAT — 8 de mayo de 2025</a></p>
</aside>`;

  const ancla3 = '<h2>Comparativa: las seis vías oficiales para obtener la constancia</h2>';
  html = html.includes(ancla3) ? html.replace(ancla3, `${nota}\n\n${ancla3}`) : `${html}\n\n${nota}`;
  console.log('nota oficial sobre facturación: añadida');
}

writeFileSync(HTML, html, 'utf8');

const palabras = html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
console.log(`palabras: ${palabras} · H2: ${(html.match(/<h2/g) ?? []).length} · H3: ${(html.match(/<h3/g) ?? []).length}`);
console.log(`tablas: ${(html.match(/<table/g) ?? []).length} · enlaces oficiales: ${new Set([...html.matchAll(/href="(https?:\/\/(?:www\.)?(?:sat\.gob\.mx|gob\.mx)[^"]*)"/g)].map((m) => m[1])).size}`);
