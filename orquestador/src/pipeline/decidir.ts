/**
 * Efectos de cada estado del selector.
 *
 * Un único `switch` exhaustivo decide si se puede pedir brief, artículo y
 * publicación. Si aparece un estado desconocido, se falla sin publicar.
 */

import type { Decision, EstadoSeleccion, Hipotesis, Puntuacion } from '../jobs/seleccion.ts';

export const TOKENS_BRIEF = 4_500;
export const TOKENS_ARTICULO = 10_000;

export type Efecto = {
  estado: EstadoSeleccion;
  url?: string;
  consulta?: string;
  puedeBrief: boolean;
  puedeArticulo: boolean;
  puedePublicar: boolean;
  tokensEstimados: number;
  accion: string;
  motivo: string;
  datosFaltantes: string[];
  puntuacion?: Puntuacion;
  hipotesis?: Hipotesis;
};

const base = (d: Decision) => ({
  estado: d.estado,
  ...(d.url ? { url: d.url } : {}),
  motivo: d.motivo,
  ...(d.puntuacion ? { puntuacion: d.puntuacion } : {}),
  ...(d.hipotesis ? { hipotesis: d.hipotesis } : {}),
});

export function efectoDe(d: Decision): Efecto {
  switch (d.estado) {
    case 'UPDATE_CANDIDATE':
      return {
        ...base(d),
        puedeBrief: true,
        puedeArticulo: true,
        // El selector decide la siguiente etapa, no autoriza publicar:
        // la publicación sigue dependiendo de la validación y del modo del ciclo.
        puedePublicar: false,
        tokensEstimados: TOKENS_BRIEF + TOKENS_ARTICULO,
        accion: 'brief de intervención → artículo → validación (la publicación no la autoriza el selector)',
        datosFaltantes: [],
      };

    case 'CREATE_CANDIDATE':
      return {
        ...base(d),
        puedeBrief: true,
        puedeArticulo: true,
        puedePublicar: false,
        tokensEstimados: TOKENS_BRIEF + TOKENS_ARTICULO,
        accion: 'brief de contenido nuevo → artículo → validación (la publicación no la autoriza el selector)',
        datosFaltantes: [],
      };

    case 'TOOL_AUDIT_REQUIRED':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'herramienta o calculadora: se audita en un flujo aparte, nunca en el de artículos',
        datosFaltantes: [],
      };

    case 'AUDIT_REQUIRED':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'auditoría breve: no redacta ni publica',
        datosFaltantes: [],
      };

    case 'MAINTAIN':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'se mantiene intacta',
        datosFaltantes: [],
      };

    case 'NO_ACTION':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'sin acción: cero tokens',
        datosFaltantes: [],
      };

    case 'NEEDS_DATA':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'faltan datos: no redacta',
        datosFaltantes: ['métricas de página + consulta en Search Console', 'o inventario actualizado de la URL'],
      };

    case 'NEEDS_HUMAN_REVIEW':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'requiere revisión humana: no redacta',
        datosFaltantes: [],
      };

    case 'DEFERRED_BY_COOLDOWN':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: `en espera${d.esperaDias ? ` ${d.esperaDias} días` : ''}: no se toca todavía`,
        datosFaltantes: [],
      };

    case 'DEFERRED_BY_BUDGET':
      return {
        ...base(d),
        puedeBrief: false,
        puedeArticulo: false,
        puedePublicar: false,
        tokensEstimados: 0,
        accion: 'aplazado por presupuesto: se conserva para la próxima corrida',
        datosFaltantes: [],
      };

    default: {
      const desconocido: never = d.estado;
      throw new Error(`estado de selección desconocido: ${String(desconocido)}. Se detiene sin publicar.`);
    }
  }
}


/**
 * ¿Hay hueco real para contenido nuevo? Solo si la consulta tiene demanda y
 * ninguna página del mercado la cubre por título o slug. Una consulta sin URL
 * no basta: hay que demostrar que falta la pieza.
 */
export function esHuecoReal(
  consulta: string,
  perfiles: Array<{ url: string; consultas: Array<{ query: string; impressions: number }> }>,
  umbralImpresiones = 500,
): { hueco: boolean; motivo: string; cubre?: string } {
  const tokens = consulta.toLowerCase().split(/[^a-z0-9áéíóúñ]+/).filter((t) => t.length > 3);
  const impresiones = perfiles.reduce(
    (a, p) => a + p.consultas.filter((c) => c.query.toLowerCase() === consulta.toLowerCase()).reduce((x, c) => x + c.impressions, 0),
    0,
  );

  for (const p of perfiles) {
    const slug = p.url.toLowerCase().split('/').filter(Boolean).pop() ?? '';
    const enSlug = tokens.filter((t) => slug.includes(t)).length;
    const tieneDatos = p.consultas.some((c) => c.query.toLowerCase() === consulta.toLowerCase());
    if (tieneDatos && tokens.length > 0 && enSlug / tokens.length >= 0.5) {
      return { hueco: false, motivo: 'la consulta ya tiene una URL propia que la cubre', cubre: p.url };
    }
  }
  if (impresiones < umbralImpresiones) {
    return { hueco: false, motivo: `demanda insuficiente: ${impresiones} impresiones (mínimo ${umbralImpresiones})` };
  }
  return { hueco: true, motivo: `${impresiones.toLocaleString('es-MX')} impresiones y ninguna URL propia que las cubra` };
}
