/**
 * Componentes del formato visual oficial de IE.
 *
 * Fuente: `GUIA-VISUAL-BLOG-IE-ALEGRA.md` v1.0. Cada función reproduce el HTML
 * de la guía —estilos en línea, etiquetas semánticas, `aria` y `scope`— para que
 * el artículo se vea igual que la referencia sin depender del CSS del tema.
 *
 * Reglas de la guía que se respetan aquí:
 *  - el contenido esencial es texto HTML, nunca una imagen
 *  - las cuadrículas usan auto-fit, nunca columnas fijas
 *  - las tablas llevan `scope` y contenedor con scroll horizontal
 *  - no se añaden estilos globales ni se toca canonical, robots, slug ni schema
 */

const esc = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Paleta de la guía, sección 3. */
export const PALETA = {
  navy: '#18283F',
  navy2: '#203B59',
  navy3: '#244665',
  aqua: '#00D6BC',
  verde: '#50EEA2',
  lima: '#B0EE44',
  fondoTarjeta: '#F4FAF9',
  borde: '#D9E7E5',
  amarilloFondo: '#FFF9E8',
  amarilloBorde: '#F3D37A',
  texto: '#2B3B48',
  secundario: '#5F6B7A',
} as const;

/** 5.1 Respuesta rápida — después de la introducción y antes del índice. */
export function respuestaRapida(respuesta: string, aclaracion = ''): string {
  return `<section aria-label="Respuesta rápida" style="background:linear-gradient(135deg,#18283F 0%,#203B59 100%);color:#ffffff;padding:28px;border-radius:18px;margin:0 0 28px;">
  <p style="margin:0 0 8px;color:#50EEA2;font-weight:800;">Respuesta rápida</p>
  <p style="margin:0;font-size:18px;line-height:1.65;">
    <strong>${esc(respuesta)}</strong>${aclaracion ? ` ${esc(aclaracion)}` : ''}
  </p>
</section>`;
}

export type DatoClaveGuia = { value: string; label: string; tone?: 'aqua' | 'azul' | 'amarillo' };

/** Fondos admitidos por el componente 5.2: neutro, informativo y advertencia. */
const FONDOS = [
  { background: '#EEF4FF', border: '#C8D7F2' },
  { background: '#F4FAF9', border: '#D9E7E5' },
  { background: '#FFF9E8', border: '#F3D37A' },
] as const;

/**
 * 5.2 Datos clave — mínimo 2 y máximo 4 cifras verificables.
 *
 * La guía lo coloca después del primer H2 o del contexto que explique las
 * cifras, no antes: el lector necesita saber de qué se habla cuando ve el número.
 */
export function datosClave(
  datos: DatoClaveGuia[],
  o: { titulo?: string; fuente?: { nombre: string; url: string; fecha: string } } = {},
): string {
  const titulo = o.titulo ?? 'Datos clave';
  const items = datos.slice(0, 4);
  const tarjetas = items
    .map((d, i) => {
      const f = FONDOS[i % FONDOS.length]!;
      return `    <article style="background:${f.background};border:1px solid ${f.border};border-radius:12px;padding:18px;">
      <p style="margin:0 0 8px;color:#18283F;font-size:27px;line-height:1.15;font-weight:800;">${esc(d.value)}</p>
      <p style="margin:0;color:#5F6B7A;font-size:14px;line-height:1.55;">${esc(d.label)}</p>
    </article>`;
    })
    .join('\n');

  return `<section aria-labelledby="datos-clave-titulo" style="margin:30px 0;border:1px solid #D9E7E5;border-radius:16px;overflow:hidden;background:#ffffff;">
  <header style="background:#18283F;color:#ffffff;padding:18px 20px;">
    <span style="display:inline-block;background:#00D6BC;color:#18283F;border-radius:999px;padding:5px 11px;font-size:12px;font-weight:800;letter-spacing:.03em;">DATO CLAVE</span>
    <h2 id="datos-clave-titulo" style="margin:10px 0 0;color:#ffffff;font-size:22px;">${esc(titulo)}</h2>
  </header>

  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;padding:20px;">
${tarjetas}
  </div>${o.fuente ? `
  <p style="margin:0;padding:0 20px 18px;color:#5F6B7A;font-size:12.5px;line-height:1.5;">
    Fuente: <a href="${esc(o.fuente.url)}" target="_blank" rel="noopener" style="color:#0C5E9C;text-decoration:underline;">${esc(o.fuente.nombre)}</a>, consultado en ${esc(o.fuente.fecha)}.
  </p>` : ''}
</section>`;
}

/** 5.3 Tarjetas con H3 — comparar categorías cualitativas. */
export function tarjetas(items: Array<{ titulo: string; texto: string }>, descripcion = 'Comparación'): string {
  const acentos = [PALETA.aqua, PALETA.verde, PALETA.lima];
  const cuerpo = items
    .slice(0, 4)
    .map(
      (t, i) => `    <article style="background:#ffffff;border-top:5px solid ${acentos[i % acentos.length]};box-shadow:0 8px 24px rgba(24,40,63,.08);border-radius:14px;padding:20px;">
      <h3 style="margin:0 0 8px;color:#18283F;font-size:18px;line-height:1.4;">${esc(t.titulo)}</h3>
      <p style="margin:0;color:#2B3B48;font-size:16px;line-height:1.65;">${esc(t.texto)}</p>
    </article>`,
    )
    .join('\n');
  return `<section aria-label="${esc(descripcion)}" style="margin:28px 0;">
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;">
${cuerpo}
  </div>
</section>`;
}

/** 5.4 Proceso numerado — mantiene `ol`/`li`, el orden importa. */
export function proceso(items: Array<{ titulo: string; texto: string }>, descripcion = 'Proceso'): string {
  const acentos = [PALETA.lima, PALETA.aqua, PALETA.verde];
  const pasos = items
    .slice(0, 6)
    .map(
      (p, i) => `    <li style="background:#F4FAF9;border:1px solid #D9E7E5;border-radius:14px;padding:20px;">
      <span aria-hidden="true" style="display:inline-grid;place-items:center;width:36px;height:36px;border-radius:50%;background:${acentos[i % acentos.length]};color:#18283F;font-weight:800;">${i + 1}</span>
      <h3 style="margin:12px 0 8px;color:#18283F;font-size:18px;">${esc(p.titulo)}</h3>
      <p style="margin:0;color:#2B3B48;line-height:1.65;">${esc(p.texto)}</p>
    </li>`,
    )
    .join('\n');
  return `<section aria-label="${esc(descripcion)}" style="margin:28px 0;">
  <ol style="list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px;">
${pasos}
  </ol>
</section>`;
}

/** 5.5 Tabla responsive — comparar variables exactas. */
export function tabla(columnas: string[], filas: string[][], pie = ''): string {
  const cabecera = columnas.map((c) => `        <th scope="col" style="padding:14px;text-align:left;">${esc(c)}</th>`).join('\n');
  const cuerpo = filas
    .map((fila, i) => {
      const fondo = i % 2 === 1 ? ' style="background:#F8FCFB;"' : '';
      const celdas = fila
        .map((celda, j) =>
          j === 0
            ? `<th scope="row" style="padding:14px;text-align:left;border-top:1px solid #D9E7E5;">${esc(celda)}</th>`
            : `<td style="padding:14px;border-top:1px solid #D9E7E5;">${esc(celda)}</td>`,
        )
        .join('\n        ');
      return `      <tr${fondo}>\n        ${celdas}\n      </tr>`;
    })
    .join('\n');

  return `<figure style="margin:26px 0;overflow-x:auto;">
  <table style="width:100%;min-width:680px;border-collapse:separate;border-spacing:0;border:1px solid #D9E7E5;border-radius:14px;overflow:hidden;">
    <thead>
      <tr style="background:#18283F;color:#ffffff;">
${cabecera}
      </tr>
    </thead>
    <tbody>
${cuerpo}
    </tbody>
  </table>${pie ? `\n  <figcaption style="margin-top:10px;color:#5F6B7A;font-size:14px;">${esc(pie)}</figcaption>` : ''}
</figure>`;
}

/** 5.6 Nota importante o normativa — con fuente oficial obligatoria. */
export function notaImportante(texto: string, fuenteUrl: string, fuenteNombre: string): string {
  return `<aside style="background:#FFF9E8;border:1px solid #F3D37A;border-left:5px solid #F3D37A;padding:20px 22px;border-radius:12px;margin:28px 0;">
  <p style="margin:0;color:#18283F;font-weight:800;">Nota importante</p>
  <p style="margin:10px 0 0;color:#2B3B48;font-size:15px;line-height:1.65;">${esc(texto)}</p>
  <p style="margin:10px 0 0;font-size:13px;">
    <a href="${esc(fuenteUrl)}" target="_blank" rel="noopener" style="color:#0C5E9C;text-decoration:underline;">${esc(fuenteNombre)}</a>
  </p>
</aside>`;
}

/** 5.7 Interlink destacado — 1 a 4 enlaces internos por artículo. */
export function interlink(url: string, ancla: string): string {
  return `<aside style="background:#18283F;padding:20px;border-radius:10px;margin:30px 0;">
  <p style="color:#ffffff;margin:0;font-size:16px;font-weight:600;">
    Te puede interesar
    <a href="${esc(url)}" style="color:#00D6BC;text-decoration:underline;font-weight:700;">${esc(ancla)}</a>
  </p>
</aside>`;
}

/** 5.8 Tip Alegra — máximo 1 o 2 por artículo. */
export function tipAlegra(texto: string): string {
  return `<aside style="background:#E8FBF6;border-left:5px solid #00D6BC;padding:20px 22px;border-radius:12px;margin:28px 0;">
  <p style="margin:0;color:#18283F;font-weight:800;">#TipAlegra</p>
  <p style="margin:10px 0 0;color:#2B3B48;font-size:15px;line-height:1.65;">${esc(texto)}</p>
</aside>`;
}

/** 5.10 FAQs desplegables — respuestas directas en las dos primeras frases. */
export function faqs(items: Array<{ pregunta: string; respuesta: string }>): string {
  const cuerpo = items
    .map(
      (f) => `  <details style="border:1px solid #D9E7E5;border-radius:12px;padding:16px 18px;background:#ffffff;">
    <summary style="font-weight:700;cursor:pointer;color:#18283F;">${esc(f.pregunta)}</summary>
    <p style="margin:12px 0 0;color:#2B3B48;line-height:1.65;">${esc(f.respuesta)}</p>
  </details>`,
    )
    .join('\n');
  return `<section aria-label="Preguntas frecuentes" style="display:grid;gap:12px;margin:22px 0;">
${cuerpo}
</section>`;
}

/** 5.11 CTA final — nunca antes de resolver la intención. */
export function ctaFinal(titulo: string, texto: string, url: string, cta: string): string {
  return `<section aria-label="Conoce Alegra" style="background:linear-gradient(135deg,#18283F,#244665);color:#ffffff;border-radius:18px;padding:28px;margin:30px 0;text-align:center;">
  <h2 style="color:#ffffff;margin:0 0 10px;font-size:24px;">${esc(titulo)}</h2>
  <p style="margin:0 auto 18px;max-width:680px;line-height:1.65;">${esc(texto)}</p>
  <a href="${esc(url)}" style="display:inline-block;background:#B0EE44;color:#18283F;text-decoration:none;font-weight:800;padding:12px 22px;border-radius:999px;">${esc(cta)}</a>
</section>`;
}
