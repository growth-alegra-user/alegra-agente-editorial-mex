/**
 * Compone un artículo completo con el orden visual de la guía IE (sección 4).
 *
 * Diferencia con el renderizador anterior: aquí los bloques son los de la guía
 * —respuesta rápida, datos clave, tarjetas, pasos, tabla, nota, tip, FAQs, CTA—
 * y el artículo se arma en ese orden.
 *
 * El índice NO se genera: WordPress y Rank Math lo construyen solos. Añadirlo
 * aquí daría dos índices en la página.
 */

import {
  ctaFinal,
  datosClave,
  faqs as bloqueFaqs,
  interlink as bloqueInterlink,
  notaImportante,
  proceso,
  respuestaRapida,
  tabla as bloqueTabla,
  tarjetas as bloqueTarjetas,
  tipAlegra,
  type DatoClaveGuia,
} from './componentes-guia.ts';

const esc = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type ComponenteGuia =
  | { tipo: 'datos'; datos: DatoClaveGuia[]; titulo?: string; fuente?: { nombre: string; url: string; fecha: string } }
  | { tipo: 'tarjetas'; items: Array<{ titulo: string; texto: string }>; descripcion?: string }
  | { tipo: 'pasos'; items: Array<{ titulo: string; texto: string }>; descripcion?: string }
  | { tipo: 'tabla'; columnas: string[]; filas: string[][]; pie?: string };

export type ContenidoGuia = {
  h1: string;
  /** Los párrafos llegan ya con enlaces y negritas en HTML. */
  intro: string[];
  respuestaRapida?: { respuesta: string; aclaracion?: string };
  secciones: Array<{ h2: string; parrafos: string[]; componentes?: ComponenteGuia[] }>;
  infografia?: { url: string; alt: string; pie?: string };
  interlink?: { url: string; ancla: string };
  nota?: { texto: string; fuenteUrl: string; fuenteNombre: string };
  tip?: string;
  faqs?: Array<{ pregunta: string; respuesta: string }>;
  fuentes?: Array<{ nombre: string; url: string; detalle?: string }>;
  resumen?: string;
  cta?: { titulo: string; texto: string; url: string; boton: string };
};

const renderComponente = (c: ComponenteGuia): string => {
  switch (c.tipo) {
    case 'datos':
      return datosClave(c.datos, { ...(c.titulo ? { titulo: c.titulo } : {}), ...(c.fuente ? { fuente: c.fuente } : {}) });
    case 'tarjetas':
      return bloqueTarjetas(c.items, c.descripcion);
    case 'pasos':
      return proceso(c.items, c.descripcion);
    case 'tabla':
      return bloqueTabla(c.columnas, c.filas, c.pie);
  }
};

/** Guía 4: orden visual recomendado, sin índice (lo pone WordPress). */
export function componerArticulo(c: ContenidoGuia): string {
  const partes: string[] = [];

  partes.push(`<h1>${esc(c.h1)}</h1>`);
  for (const p of c.intro) partes.push(`<p>${p}</p>`);

  if (c.respuestaRapida) {
    partes.push(respuestaRapida(c.respuestaRapida.respuesta, c.respuestaRapida.aclaracion ?? ''));
  }

  for (const s of c.secciones) {
    partes.push(`<h2>${esc(s.h2)}</h2>`);
    for (const p of s.parrafos) partes.push(`<p>${p}</p>`);
    for (const comp of s.componentes ?? []) partes.push(renderComponente(comp));
  }

  if (c.infografia) {
    partes.push(`<figure style="margin:32px auto;max-width:1080px;text-align:center;">
  <img src="${esc(c.infografia.url)}" alt="${esc(c.infografia.alt)}" width="1080" height="1080" loading="lazy" decoding="async" style="display:block;width:100%;height:auto;border-radius:16px;">${c.infografia.pie ? `\n  <figcaption style="margin-top:10px;font-size:14px;color:#5F6B7A;">${esc(c.infografia.pie)}</figcaption>` : ''}
</figure>`);
  }

  if (c.interlink) partes.push(bloqueInterlink(c.interlink.url, c.interlink.ancla));
  if (c.nota) partes.push(notaImportante(c.nota.texto, c.nota.fuenteUrl, c.nota.fuenteNombre));
  if (c.tip) partes.push(tipAlegra(c.tip));

  if (c.faqs && c.faqs.length > 0) {
    partes.push('<h2>Preguntas frecuentes</h2>');
    partes.push(bloqueFaqs(c.faqs));
  }

  if (c.fuentes && c.fuentes.length > 0) {
    partes.push('<h2>Fuentes</h2>');
    partes.push(
      `<ul>\n${c.fuentes
        .map(
          (f) =>
            `  <li><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.nombre)}</a>${f.detalle ? `. ${esc(f.detalle)}` : ''}</li>`,
        )
        .join('\n')}\n</ul>`,
    );
  }

  if (c.resumen) {
    partes.push('<h2>En resumen</h2>');
    partes.push(`<p>${c.resumen}</p>`);
  }

  if (c.cta) partes.push(ctaFinal(c.cta.titulo, c.cta.texto, c.cta.url, c.cta.boton));

  return partes.join('\n\n');
}

/**
 * Comprobaciones de la guía (sección 12) sobre un artículo ya compuesto. Son
 * las que se pueden medir en código; el resto es revisión editorial.
 */
export function revisarGuia(html: string): { ok: boolean; fallos: string[] } {
  const fallos: string[] = [];
  const h1 = (html.match(/<h1\b/gi) ?? []).length;
  if (h1 !== 1) fallos.push(`la guía pide un solo H1 y hay ${h1}`);

  if (!/aria-label="Respuesta rápida"/i.test(html)) fallos.push('falta la respuesta rápida (5.1)');

  const visuales = ['aria-label="Respuesta rápida"', 'aria-labelledby="datos-clave-titulo"', 'class="', '<table', '<aside', '<details']
    .map((m) => (html.match(new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')) ?? []).length)
    .reduce((a, b) => a + b, 0);
  if (visuales < 2) fallos.push('la guía pide entre 2 y 5 componentes visuales');

  // El índice lo genera WordPress: si viene en el HTML, hay dos.
  if (/wp:rank-math\/toc-block|rank-math-toc/i.test(html)) fallos.push('el artículo trae un índice propio: WordPress ya lo genera');

  const faqDetails = (html.match(/<details\b/gi) ?? []).length;
  if (faqDetails > 0 && !/Preguntas frecuentes/i.test(html)) fallos.push('hay FAQs desplegables sin H2 de preguntas frecuentes');

  const tablasSinContenedor = (html.match(/<table/gi) ?? []).length - (html.match(/overflow-x:auto/gi) ?? []).length;
  if (tablasSinContenedor > 0) fallos.push('hay tablas sin contenedor con desplazamiento horizontal (5.5)');

  return { ok: fallos.length === 0, fallos };
}
