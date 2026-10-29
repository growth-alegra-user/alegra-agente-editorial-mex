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
  h3?: Array<{ text: string; paragraphs: string[] }>;
};

export type DraftContent = DraftMeta & {
  h1: string;
  intro: string[];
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

const p = (t: string): string => `<p>${esc(t)}</p>`;

export function renderDraft(d: DraftContent, opts: { leadMagnetUrl?: string } = {}): string {
  const parts: string[] = [];

  parts.push(`<h1>${esc(d.h1)}</h1>`);
  for (const t of d.intro) parts.push(p(t));

  for (const s of d.sections) {
    parts.push(`<h2>${esc(s.h2)}</h2>`);
    for (const t of s.paragraphs) parts.push(p(t));
    if (s.component) parts.push(renderComponent(s.component));
    for (const sub of s.h3 ?? []) {
      parts.push(`<h3>${esc(sub.text)}</h3>`);
      for (const t of sub.paragraphs) parts.push(p(t));
    }
  }

  if (d.faqs.length > 0) {
    parts.push('<h2>Preguntas frecuentes</h2>');
    for (const f of d.faqs) {
      parts.push(`<h3>${esc(f.q)}</h3>`);
      parts.push(p(f.a));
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
