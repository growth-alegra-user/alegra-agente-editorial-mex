/**
 * Ensambla el HTML del borrador a partir de la estructura editorial.
 *
 * Los H2 y H3 reales van fuera de los componentes, como exige la guía.
 */

import { esc, renderComponent, type ComponentSpec } from './html.ts';
import type { DraftMeta } from './seo.ts';

export type DraftSection = {
  h2: string;
  paragraphs: string[];
  component?: ComponentSpec;
  /** Piezas adicionales (una sección puede llevar tarjetas Y pasos). */
  extra?: ComponentSpec[];
  h3?: Array<{ text: string; paragraphs: string[] }>;
};

export type DraftContent = DraftMeta & {
  /** Los párrafos vienen del conversor de Markdown: ya están escapados y con
   *  negritas/enlaces en HTML. El renderizador no debe volver a escaparlos. */
  htmlParagraphs?: boolean;
  h1: string;
  intro: string[];
  /**
   * Forma editorial. Si se declara, manda sobre la deducción automática; si no,
   * se deduce de la estructura y de las keywords (ver completeness.ts).
   */
  articleType?: 'pilar' | 'satelite';
  /** Etapa del funnel que declara el modelo. Se contrasta con la deducción por consulta. */
  funnel?: 'TOFU' | 'MOFU' | 'BOFU';
  /**
   * Ficha de datos clave. Se renderiza SIEMPRE entre la introducción y el
   * primer H2; el validador rechaza un borrador sin ella o con ella mal situada.
   */
  ficha?: {
    title: string;
    tag?: string;
    items: Array<{ value: string; label: string; tone?: 'aqua' | 'azul' | 'amarillo' }>;
  };
  sections: DraftSection[];
  faqs: Array<{ q: string; a: string }>;
  resumen?: string[];
  /** Activo de conversión. La URL no la propone el modelo: viene del mercado. */
  leadMagnet?: {
    title: string;
    description: string;
    bullets: string[];
    ctaText: string;
  };
};

// Los párrafos que vienen del conversor de Markdown ya traen negritas y enlaces
// en HTML (y escapan el resto); el texto del camino JSON se escapa aquí.
const p = (t: string, raw = false): string => `<p>${raw ? t : esc(t)}</p>`;

export function renderDraft(d: DraftContent, opts: { leadMagnetUrl?: string; heroUrl?: string } = {}): string {
  const parts: string[] = [];

  parts.push(`<h1>${esc(d.h1)}</h1>`);
  // Imagen principal: la portada del artículo. Va pegada al título porque en
  // WordPress la destacada se coloca arriba del contenido.
  if (opts.heroUrl) {
    parts.push(
      `<figure class="ie-hero"><img src="${esc(opts.heroUrl)}" alt="${esc(d.h1)}" loading="eager" width="1200" height="630"></figure>`,
    );
  }
  const crudo = d.htmlParagraphs === true;
  for (const t of d.intro) parts.push(p(t, crudo));

  // La ficha va aquí a propósito: después de la intro y antes del primer H2.
  if (d.ficha && d.ficha.items.length > 0) {
    parts.push(renderComponent({ type: 'ficha', ...d.ficha }));
  }

  for (const s of d.sections) {
    parts.push(`<h2>${esc(s.h2)}</h2>`);
    for (const t of s.paragraphs) parts.push(p(t, crudo));
    if (s.component) parts.push(renderComponent(s.component));
    for (const otro of s.extra ?? []) parts.push(renderComponent(otro));
    for (const sub of s.h3 ?? []) {
      parts.push(`<h3>${esc(sub.text)}</h3>`);
      for (const t of sub.paragraphs) parts.push(p(t, crudo));
    }
  }

  if (d.faqs.length > 0) {
    parts.push('<h2>Preguntas frecuentes</h2>');
    for (const f of d.faqs) {
      parts.push(`<h3>${esc(f.q)}</h3>`);
      parts.push(p(f.a, crudo));
    }
  }

  if (d.resumen && d.resumen.length > 0) {
    parts.push(renderComponent({ type: 'resumen', items: d.resumen }));
  }

  if (d.leadMagnet && opts.leadMagnetUrl) {
    parts.push(
      renderComponent({
        type: 'leadmagnet',
        title: d.leadMagnet.title,
        description: d.leadMagnet.description,
        bullets: d.leadMagnet.bullets,
        ctaText: d.leadMagnet.ctaText,
        url: opts.leadMagnetUrl,
      }),
    );
  }

  return parts.join('\n\n');
}
