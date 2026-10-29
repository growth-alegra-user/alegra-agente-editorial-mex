/**
 * Plan de intervención: qué se toca exactamente en una URL publicada.
 *
 * Sirve para que quien aprueba sepa qué cambia antes de aceptar. La URL y el
 * slug NO están entre los cambios, y nunca pueden estarlo.
 */

import type { DraftContent } from './render.ts';

export type PlanChange = {
  /** Qué se modifica: title, meta description, H2, componentes… */
  field: string;
  /** Valor actual, si se conoce. */
  from?: string;
  to: string;
};

export type InterventionPlan = {
  url: string;
  slug: string;
  changes: PlanChange[];
  /** Lo que este plan garantiza que NO se toca. */
  invariants: string[];
};

export const INVARIANTS = [
  'La URL publicada no cambia: ni el slug, ni la ruta, ni la estructura de enlaces.',
  'No se toca el canonical, ni robots, ni el schema, ni las redirecciones.',
  'No se publica: el resultado queda en borrador para tu revisión.',
];

export function slugOfUrl(url: string): string {
  try {
    const parts = new URL(url).pathname.replace(/^\/|\/$/g, '').split('/');
    return parts[parts.length - 1] ?? '';
  } catch {
    return '';
  }
}

/** Plan detallado a partir del borrador generado. */
export function planFromDraft(content: DraftContent, targetUrl: string, currentTitle?: string): InterventionPlan {
  const changes: PlanChange[] = [];

  changes.push({
    field: 'Título (H1 y title SEO)',
    ...(currentTitle ? { from: currentTitle } : {}),
    to: content.title,
  });

  changes.push({ field: 'Meta description', to: content.metaDescription });

  const h2s = content.sections.map((s) => s.h2);
  if (h2s.length > 0) {
    changes.push({
      field: `Estructura: ${h2s.length} secciones H2${content.faqs.length > 0 ? ' + bloque de preguntas' : ''}`,
      to: h2s.join(' · '),
    });
  }

  const comps: string[] = [];
  for (const s of content.sections) {
    if (s.component) comps.push(s.component.type);
  }

  if (comps.length > 0) {
    changes.push({ field: `Componentes visuales (${comps.length})`, to: comps.join(', ') });
  }

  const h3 = content.sections.flatMap((s) => (s.h3 ?? []).map((x) => x.text));
  if (h3.length > 0) {
    changes.push({ field: `Subsecciones H3 (${h3.length})`, to: h3.join(' · ') });
  }

  return {
    url: targetUrl,
    slug: content.slug,
    changes,
    invariants: INVARIANTS,
  };
}

/** Plan mínimo cuando todavía no hay borrador: solo la decisión y su alcance. */
export function planFromDecision(opts: {
  url: string;
  action: string;
  signal: string;
  detail?: string;
}): InterventionPlan {
  return {
    url: opts.url,
    slug: slugOfUrl(opts.url),
    changes: [
      { field: 'Acción sobre el contenido existente', to: opts.action },
      { field: 'Motivo (señal detectada)', to: opts.signal },
      ...(opts.detail ? [{ field: 'Alcance', to: opts.detail }] : []),
    ],
    invariants: [
      ...INVARIANTS,
      'Sin plan detallado todavía: el detalle llega cuando se genere el borrador.',
    ],
  };
}

/** Resumen de una línea para la tarjeta de Chat. */
export function planSummary(plan: InterventionPlan): string {
  const campos = plan.changes.map((c) => c.field).join(' · ');
  return campos.length > 220 ? `${campos.slice(0, 217)}…` : campos;
}
