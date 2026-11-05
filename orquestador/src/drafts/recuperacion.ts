/**
 * Recuperación desde la revisión histórica.
 *
 * El problema que resuelve: una reescritura pierde una tabla, una lista o una
 * fuente que el plan no deja perder. Hasta ahora el único final posible era
 * «falla, se restaura y se avisa» — y el bloque bueno se quedaba en el historial
 * de WordPress, donde solo una persona lo encontraba.
 *
 * Aquí se busca el activo en las revisiones de la propia entrada, se toma el
 * trozo exacto y se repone en la propuesta. Solo se repone lo que ya estaba
 * publicado: no se añade nada nuevo, no se reescribe nada y no se reordena el
 * artículo. El bloque recuperado va al final de la sección con el mismo H2 si
 * sigue existiendo, o al final del artículo si esa sección desapareció.
 */

import { dividirEnBloques } from './editarBloque.ts';
import { extraerActivo, inventarioActivos, type Activo } from './preservacion.ts';

export type Revision = { id: number; modified: string; html: string };

export type Recuperado = {
  assetId: string;
  tipo: string;
  revisionId: number;
  /** H2 de la sección que contenía el activo en esa revisión (null si era la intro). */
  seccion: string | null;
  destino: string;
};

export type ResultadoRecuperacion = {
  html: string;
  recuperados: Recuperado[];
  sinRevision: string[];
};

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** La sección (H2) de esa revisión que contenía el activo. */
export function seccionConActivo(html: string, assetId: string): { seccion: string | null; bloque: string } | null {
  for (const b of dividirEnBloques(html)) {
    if (inventarioActivos(b.html).some((a) => a.assetId === assetId)) return { seccion: b.ancla, bloque: b.html };
  }
  return null;
}

/**
 * Las revisiones llegan de la más nueva a la más antigua: se toma la primera que
 * todavía tenga el activo, que es la más parecida al artículo actual.
 */
export function buscarEnRevisiones(assetId: string, revisiones: Revision[]): { revisionId: number; seccion: string | null } | null {
  for (const r of revisiones) {
    const encontrado = seccionConActivo(r.html, assetId);
    if (encontrado) return { revisionId: r.id, seccion: encontrado.seccion };
  }
  return null;
}

/**
 * Repone en la propuesta el trozo exacto de cada activo perdido.
 *
 * Devuelve el HTML nuevo y el detalle de qué se recuperó y de dónde. Los activos
 * que no aparecen en ninguna revisión se devuelven en `sinRevision` para que el
 * llamador falle con la lista exacta, no con «algo se perdió».
 */
export function reponerActivosPerdidos(e: {
  htmlPropuesta: string;
  faltantes: Activo[];
  revisiones: Revision[];
}): ResultadoRecuperacion {
  const recuperados: Recuperado[] = [];
  const sinRevision: string[] = [];
  let html = e.htmlPropuesta;

  for (const activo of e.faltantes) {
    const enRevision = buscarEnRevisiones(activo.assetId, e.revisiones);
    const revision = enRevision ? e.revisiones.find((r) => r.id === enRevision.revisionId) : undefined;
    const trozo = revision ? extraerActivo(revision.html, activo.assetId) : null;
    if (!enRevision || !trozo) {
      sinRevision.push(`${activo.tipo.toLowerCase()} ${activo.assetId}`);
      continue;
    }

    const destino = enRevision.seccion
      ? dividirEnBloques(html).find((b) => b.ancla && norm(b.ancla) === norm(enRevision.seccion!))
      : undefined;

    if (destino && enRevision.seccion) {
      // Al final de la misma sección: el activo vuelve a su sitio sin tocar la prosa.
      const bloques = dividirEnBloques(html);
      const i = bloques.findIndex((b) => b.ancla && norm(b.ancla) === norm(enRevision.seccion!));
      const siguiente = bloques[i + 1];
      const fin = siguiente ? siguiente.inicio : html.length;
      html = `${html.slice(0, fin).trimEnd()}\n${trozo}\n${html.slice(fin)}`.trimEnd();
    } else {
      html = `${html.trimEnd()}\n${trozo}`;
    }

    recuperados.push({
      assetId: activo.assetId,
      tipo: activo.tipo,
      revisionId: enRevision.revisionId,
      seccion: enRevision.seccion,
      destino: destino ? `final de «${enRevision.seccion}»` : 'final del artículo',
    });
  }

  return { html, recuperados, sinRevision };
}
