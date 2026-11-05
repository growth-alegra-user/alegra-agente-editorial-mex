/**
 * Componentes HTML del blog IE.
 *
 * Fuente: `references/html-blocks.md` de la skill de Panamá (paleta y estructura
 * oficiales) más el sistema editorial de `alegra-blog-ie`.
 *
 * Reglas que se respetan aquí, no en el prompt:
 *  - HTML semántico (`section`, `article`, `ol`, `aside`, `figure`), no divs mudos.
 *  - Los H2 y H3 reales van FUERA del componente.
 *  - Texto visible e indexable: nunca información esencial solo en imagen.
 *  - 2-3 columnas en escritorio, 1 en móvil (`auto-fit` + `minmax`).
 */

export const PALETTE = {
  verde: '#B0EE44',
  verde2: '#50eea2',
  aqua: '#06ecd0',
  neutro: '#0c2334',
  azul: '#18283F',
  fondo: '#ffffff',
  borde: '#dfe9ea',
  texto: '#2b3b48',
  notaFondo: '#f7fdef',
  tipFondo: '#eefaf6',
} as const;

const P = PALETTE;

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 1. Tarjetas de decisión o comparación (2-4 tarjetas). */
export function cards(items: Array<{ title: string; text: string }>): string {
  const cardsHtml = items
    .map(
      (c) => `  <article style="padding:18px 20px;border:1px solid ${P.borde};border-radius:14px;background:${P.fondo};">
    <p style="margin:0 0 6px 0;color:${P.azul};font-weight:800;font-size:15px;line-height:1.35;">${esc(c.title)}</p>
    <p style="margin:0;color:${P.texto};font-size:14.5px;line-height:1.7;">${esc(c.text)}</p>
  </article>`,
    )
    .join('\n');

  return `<section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px;margin:26px 0;">
${cardsHtml}
</section>`;
}

/** 2. Proceso numerado con círculos aqua.
 *
 * Se usa inline-block, NO grid: dentro del contenido de WordPress el tema
 * colapsa `grid-template-columns` y el texto queda una palabra por línea.
 */
export function steps(items: string[]): string {
  const lis = items
    .map(
      (t, i) => `  <li style="margin:10px 0;padding:16px 18px;border:1px solid ${P.borde};border-radius:12px;background:${P.fondo};list-style:none;">
    <span style="display:inline-block;width:28px;height:28px;border-radius:50%;background:${P.aqua};color:${P.neutro};font-weight:800;font-size:14px;text-align:center;line-height:28px;margin-right:10px;vertical-align:top;">${i + 1}</span><span style="color:${P.texto};font-size:15px;line-height:1.7;">${esc(t)}</span>
  </li>`,
    )
    .join('\n');

  return `<ol style="list-style:none;margin:26px 0;padding:0;">
${lis}
</ol>`;
}

/** 3. Tabla responsiva. Solo con comparación real. */
export function table(headers: string[], rows: string[][]): string {
  const th = headers.map((h) => `<th style="padding:12px;text-align:left;">${esc(h)}</th>`).join('\n        ');
  const tr = rows
    .map(
      (r) =>
        `      <tr style="border-bottom:1px solid ${P.borde};">\n${r
          .map((c) => `        <td style="padding:12px;">${esc(c)}</td>`)
          .join('\n')}\n      </tr>`,
    )
    .join('\n');

  return `<figure style="margin:26px 0;overflow-x:auto;">
  <table style="width:100%;border-collapse:collapse;font-size:14.5px;">
    <thead>
      <tr style="background:${P.azul};color:#ffffff;">
        ${th}
      </tr>
    </thead>
    <tbody>
${tr}
    </tbody>
  </table>
</figure>`;
}

/** 4. Nota importante con fuente oficial. Obligatoria en temas fiscales. */
export function notaImportante(text: string, sourceUrl: string, sourceTitle: string): string {
  return `<aside style="margin:26px 0;padding:20px 24px;border-left:5px solid ${P.verde};border-radius:0 13px 13px 0;background:${P.notaFondo};">
  <p style="margin:0 0 8px 0;color:${P.azul};font-weight:800;font-size:15.5px;">⚠️ Nota importante</p>
  <p style="margin:0;color:${P.texto};font-size:15px;line-height:1.75;">${esc(text)}</p>
  <p style="margin:10px 0 0 0;font-size:13px;"><a href="${esc(sourceUrl)}" target="_blank" rel="noopener" style="color:${P.neutro};text-decoration:underline;">📖 ${esc(sourceTitle)}</a></p>
</aside>`;
}

/** 5. Interlink visual. Anchor descriptivo, nunca «clic aquí». */
export function interlink(url: string, title: string): string {
  return `<aside style="background-color:${P.azul};padding:20px;border-radius:10px;margin:30px 0;">
  <p style="color:#ffffff;margin:0;font-size:16px;font-weight:600;">
    👉 Te puede interesar
    <a href="${esc(url)}" style="color:${P.aqua};text-decoration:underline;font-weight:700;">${esc(title)}</a>
  </p>
</aside>`;
}

/** 5.b Enlaces a las páginas de los productos comparados.
 *
 * En una comparativa la evidencia son las fichas de cada producto, no un portal
 * oficial del ramo. Las URLs no las propone el modelo: salen del SERP real (o
 * del sitio de Alegra en el mercado), así que nunca hay enlaces inventados.
 */
export function enlacesProductos(items: Array<{ url: string; title: string }>): string {
  const lis = items
    .slice(0, 4)
    .map(
      (i) =>
        `    <li style="margin:6px 0;"><a href="${esc(i.url)}" rel="nofollow noopener" target="_blank" style="color:${P.azul};font-weight:700;text-decoration:underline;">${esc(i.title)}</a></li>`,
    )
    .join('\n');
  return `<aside style="background-color:${P.fondo};border:1px solid ${P.borde};border-radius:12px;padding:18px 20px;margin:26px 0;">
  <p style="margin:0 0 8px 0;color:${P.azul};font-weight:800;font-size:15px;">🔗 Fichas de los productos comparados</p>
  <ul style="margin:0;padding-left:20px;color:${P.texto};font-size:15px;line-height:1.7;">
${lis}
  </ul>
</aside>`;
}

/** 6. #TipAlegra. Solo cuando una funcionalidad real resuelve el problema. */
export function tipAlegra(text: string): string {
  return `<aside style="background-color:${P.tipFondo};padding:20px;border-radius:10px;margin:30px 0;border-left:4px solid ${P.aqua};">
  <p style="margin:0;color:${P.azul};font-weight:800;font-size:16px;">🚀 #TipAlegra</p>
  <p style="margin:10px 0 0 0;color:${P.texto};font-size:14px;line-height:1.65;">${esc(text)}</p>
</aside>`;
}

/** 7. CTA de descarga de lead magnet. */
export function cta(text: string, url: string): string {
  return `<p style="margin:30px 0;text-align:center;">
  <a href="${esc(url)}" style="display:inline-block;background:${P.verde};color:${P.neutro};font-weight:800;font-size:16px;padding:14px 26px;border-radius:12px;text-decoration:none;">🎁 ${esc(text)}</a>
</p>`;
}

/** 8. «En resumen» de cierre. */
export function resumen(items: string[]): string {
  const lis = items.map((i) => `    <li style="margin:6px 0;">${esc(i)}</li>`).join('\n');
  return `<aside style="margin:26px 0;padding:20px;border:1px solid ${P.borde};border-radius:14px;background:${P.fondo};">
  <p style="margin:0 0 8px 0;color:${P.azul};font-weight:800;font-size:15.5px;">👓 En resumen</p>
  <ul style="margin:0;padding-left:20px;color:${P.texto};font-size:15px;line-height:1.7;">
${lis}
  </ul>
</aside>`;
}

/**
 * 9. Lead magnet: bloque de conversión con botón.
 *
 * Va en todas las entradas: es el activo que convierte lectura en contacto. No
 * cuenta como componente de cuerpo (igual que «En resumen»), porque no compite
 * con los 1-3 de lectura.
 */
export function leadMagnet(o: {
  title: string;
  description: string;
  bullets: string[];
  ctaText: string;
  url: string;
}): string {
  const lis = o.bullets.map((b) => `      <li style="margin:4px 0;">✅ ${esc(b)}</li>`).join('\n');
  return `<aside style="margin:34px 0;padding:24px;border-radius:14px;background:${P.azul};">
  <p style="margin:0 0 6px 0;color:${P.aqua};font-weight:800;font-size:12.5px;letter-spacing:.08em;text-transform:uppercase;">Recurso gratuito</p>
  <p style="margin:0 0 10px 0;color:#ffffff;font-weight:800;font-size:19px;line-height:1.3;">${esc(o.title)}</p>
  <p style="margin:0 0 14px 0;color:#c9d6df;font-size:14.5px;line-height:1.65;">${esc(o.description)}</p>
  <ul style="margin:0 0 18px 0;padding-left:16px;list-style:none;color:#c9d6df;font-size:14px;line-height:1.7;">
${lis}
  </ul>
  <a href="${esc(o.url)}" style="display:inline-block;background:${P.verde};color:${P.neutro};font-weight:800;font-size:15px;padding:13px 24px;border-radius:12px;text-decoration:none;">🎁 ${esc(o.ctaText)}</a>
</aside>`;
}

/**
 * Ficha de datos clave.
 *
 * Va SIEMPRE después de la introducción y ANTES del primer H2: es lo primero
 * que ve quien llega desde el buscador, y resume las cifras que sostienen el
 * artículo. Estilos propios y autocontenidos porque el tema del blog no los
 * define.
 *
 * Sin verdes: azul de marca y acentos aqua. El verde lima anterior competía con
 * los botones y hacía que la pieza pareciera de otra marca.
 */
export function ficha(o: {
  title: string;
  tag?: string;
  items: Array<{ value: string; label: string; tone?: 'aqua' | 'azul' | 'amarillo' }>;
}): string {
  const items = o.items.slice(0, 4);
  const cols = items.length >= 4 ? 'grid-4' : items.length === 3 ? 'grid-3' : 'grid-2';
  const cards = items
    .map((it) => {
      const clase = it.tone && it.tone !== 'aqua' ? ` ${it.tone}` : '';
      return `        <div class="card${clase}"><div class="big">${esc(it.value)}</div><p>${esc(it.label)}</p></div>`;
    })
    .join('\n');

  return `<div class="ie-num">
<style>
.ie-num{--navy:#18283f;--aqua:#00d6bc;--light:#f8fafc;--border:#e5eded;--text:#26384d;--muted:#667587;font-family:inherit;color:var(--text);line-height:1.65}
figure.ie-hero{margin:22px 0 26px;padding:0}
figure.ie-hero img{display:block;width:100%;height:auto;border-radius:14px;border:1px solid #e5eded}
.ie-num .box{background:#fff;border:1px solid var(--border);border-radius:14px;overflow:hidden;margin:28px 0}
.ie-num .head{background:var(--navy);padding:20px 24px}
.ie-num .head .titulo{color:#fff;margin:8px 0 0;font-size:20px;font-weight:800;line-height:1.3;display:block}
.ie-num .tag{display:inline-block;padding:5px 11px;border-radius:30px;background:var(--aqua);color:var(--navy);font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.4px}
.ie-num .body{padding:22px 24px}
.ie-num .grid-2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.ie-num .grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.ie-num .grid-4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}
.ie-num .card{background:var(--light);border:1px solid var(--border);border-radius:12px;padding:16px}
.ie-num .card.azul{background:#eef4ff;border-color:#cddcf5}
.ie-num .card.amarillo{background:#fff7e5;border-color:#f3e0b0}
.ie-num .big{font-size:28px;font-weight:800;color:var(--navy);line-height:1.2}
.ie-num .card p{margin:6px 0 0;font-size:14px;color:var(--muted)}
@media(max-width:780px){.ie-num .grid-2,.ie-num .grid-3,.ie-num .grid-4{grid-template-columns:1fr}}
</style>
  <div class="box">
    <div class="head">
      <span class="tag">${esc(o.tag ?? 'Dato clave')}</span>
      <span class="titulo">${esc(o.title)}</span>
    </div>
    <div class="body">
      <div class="${cols}">
${cards}
      </div>
    </div>
  </div>
</div>`;
}

export type ComponentSpec =
  | { type: 'cards'; items: Array<{ title: string; text: string }> }
  | { type: 'ficha'; title: string; tag?: string; items: Array<{ value: string; label: string; tone?: 'aqua' | 'azul' | 'amarillo' }> }
  | { type: 'steps'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'nota'; text: string; sourceUrl: string; sourceTitle: string }
  | { type: 'interlink'; url: string; title: string }
  | { type: 'enlaces'; items: Array<{ url: string; title: string }> }
  | { type: 'tip'; text: string }
  | { type: 'cta'; text: string; url: string }
  | { type: 'resumen'; items: string[] }
  | { type: 'leadmagnet'; title: string; description: string; bullets: string[]; ctaText: string; url: string };

export function renderComponent(c: ComponentSpec): string {
  switch (c.type) {
    case 'cards':
      return cards(c.items);
    case 'ficha':
      return ficha(c);
    case 'steps':
      return steps(c.items);
    case 'table':
      return table(c.headers, c.rows);
    case 'nota':
      return notaImportante(c.text, c.sourceUrl, c.sourceTitle);
    case 'interlink':
      return interlink(c.url, c.title);
    case 'enlaces':
      return enlacesProductos(c.items);
    case 'tip':
      return tipAlegra(c.text);
    case 'cta':
      return cta(c.text, c.url);
    case 'resumen':
      return resumen(c.items);
    case 'leadmagnet':
      return leadMagnet(c);
  }
}

/**
 * 5.c Fuente oficial citada.
 *
 * La matriz de una guía fiscal exige al menos un enlace a la fuente oficial del
 * país. El modelo tiene prohibido inventar enlaces y, aunque se le dé la URL
 * verificada, no la enlaza (México, 6-nov: tres intentos fallidos por
 * «fuente_oficial»). Si la fuente se verificó con un 200, la pone el sistema:
 * es un dato, no una redacción.
 */
export function fuentesOficiales(items: Array<{ url: string; title: string }>): string {
  const lis = items
    .slice(0, 3)
    .map(
      (i) =>
        `    <li style="margin:6px 0;"><a href="${esc(i.url)}" rel="noopener" target="_blank" style="color:${P.azul};font-weight:700;text-decoration:underline;">${esc(i.title)}</a></li>`,
    )
    .join('\n');
  return `<aside style="background-color:${P.fondo};border:1px solid ${P.borde};border-radius:12px;padding:18px 20px;margin:26px 0;">
  <p style="margin:0 0 8px 0;color:${P.azul};font-weight:800;font-size:15px;">📖 Fuente oficial</p>
  <ul style="margin:0;padding-left:20px;color:${P.texto};font-size:15px;line-height:1.7;">
${lis}
  </ul>
</aside>`;
}
