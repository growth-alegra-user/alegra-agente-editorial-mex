/**
 * Prioridades editoriales: encargos con fecha que el ciclo debe tomar en cuenta
 * en cada corrida, aunque Search Console todavía no muestre demanda.
 *
 * Distinción que este módulo mantiene:
 *  - una prioridad **no es una fuente**. Dice qué hay que cubrir y qué falta por
 *    validar, no lo que dice la ley;
 *  - mientras su `validacion.estado` sea «pendiente», el ciclo puede planear la
 *    pieza pero no puede afirmar números de Gaceta, fechas efectivas, plazos ni
 *    el detalle de cada medio. Coincidencia entre análisis de despachos no es
 *    haber leído el texto oficial;
 *  - una prioridad con `noCrear` cierra la puerta a una URL nueva sobre ese tema:
 *    el trabajo es intervenir la que ya existe.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { validarPrioridades } from './validar-prioridades.ts';

export type HechoValidado = {
  /** Qué dice la norma, en una línea. */
  dato: string;
  /** Artículo, fracción o disposición donde está. */
  articulo?: string;
  /** Cita literal, cuando se tiene. */
  cita?: string;
};

export type Validacion = {
  estado: 'pendiente' | 'validada' | 'parcial';
  motivo: string;
  /** Ficha humana donde está la lectura completa del ejemplar. */
  archivo?: string;
  /** Lo que la norma sí dice, con su artículo. Es lo único afirmable. */
  hechos?: HechoValidado[];
  /** Lo que se le atribuye y no está en el texto. */
  noDice?: string[];
};

export type FuentePrioridad = { tipo: string; nombre: string; url: string | null };

export type Prioridad = {
  id: string;
  semaforo: 'rojo' | 'amarillo' | 'verde';
  accion: 'intervenir' | 'mantener' | 'crear';
  noCrear?: boolean;
  url?: string;
  tituloActual?: string;
  tema: string;
  consultas: string[];
  coberturaActual?: string;
  novedad?: {
    providencia?: string;
    materia?: string;
    publicacionDeclarada?: string;
    vigenciaDeclarada?: string;
    periodoAdaptacion?: boolean;
    efectoDeclarado?: string;
  };
  incorporar?: string[];
  fuentes?: FuentePrioridad[];
  validacion: Validacion;
  demanda?: { consulta: string; volumen: number; serp?: string; fuente?: string };
  decision?: string;
};

const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const VACIAS = new Set([
  'para','como','desde','entre','sobre','cuando','donde','porque','este','esta','estos','estas','todo','toda','mas',
  'con','por','los','las','del','que','sus','una','uno','sin','segun','cada','sistema','nuevas','nuevos','general',
]);

/**
 * El radar de Codex escribe aquí. Vive aparte del archivo curado para que no
 * pueda sobrescribir un hecho validado con un titular: el curado siempre gana.
 * Ver docs/PRIORIDADES-RADAR.md.
 */
const archivoRadar = (dir: string, marketId: string): string => join(dir, 'prioridades', `${marketId}.radar.json`);

const leerArchivo = (ruta: string): Prioridad[] | null => {
  if (!existsSync(ruta)) return null;
  try {
    const crudo = JSON.parse(readFileSync(ruta, 'utf8')) as { items?: Prioridad[] };
    return (crudo.items ?? []).filter((p) => p?.id && p?.tema && p?.validacion?.estado);
  } catch {
    return null;
  }
};

/**
 * Lee las prioridades del mercado: primero las curadas (validadas contra el
 * ejemplar de la Gaceta), después las del radar.
 *
 * Regla de precedencia: **el tema curado gana**. Si el radar propone un tema que
 * ya está trabajado a mano, se descarta el del radar completo — incluida su
 * validación — para que una corrida automática no degrade un hecho verificado.
 */
export function cargarPrioridades(dir: string, marketId: string, prefijo?: string): Prioridad[] {
  const curadas = leerArchivo(join(dir, 'prioridades', `${marketId}.json`)) ?? [];
  const radar = leerArchivo(archivoRadar(dir, marketId)) ?? [];
  if (radar.length === 0) return curadas;

  // El radar es la única entrada no escrita por nosotras: si un item no pasa la
  // aduana, se descarta aquí y no llega al prompt. Un archivo con basura no puede
  // reescribir media docena de artículos porque nadie lo revisó antes.
  let delRadar = radar;
  if (prefijo) {
    const validos = new Set<Prioridad>();
    for (const item of radar) {
      const problemas = validarPrioridades([item], prefijo);
      if (problemas.length === 0) validos.add(item);
      else avisosDescarte.push(`radar ${marketId}: «${item.id}» descartado — ${problemas.map((x) => x.error).join('; ')}`);
    }
    delRadar = [...validos];
  }

  const clave = (p: Prioridad): string => norm(p.tema);
  const yaCurados = new Set(curadas.map(clave));
  return [...curadas, ...delRadar.filter((p) => !yaCurados.has(clave(p)))];
}

/** Motivos por los que se descartó una prioridad del radar. El ciclo los imprime. */
export const avisosDescarte: string[] = [];

/**
 * La prioridad que corresponde a un tema. Se busca por frase completa de la
 * consulta y, si no, por dos o más palabras núcleo: «factura» sola no basta para
 * arrastrar una prioridad de facturación a un artículo cualquiera.
 */
export function prioridadParaTema(prioridades: Prioridad[], textos: Array<string | undefined | null>): Prioridad | null {
  const corpus = norm(textos.filter(Boolean).join(' '));
  if (!corpus) return null;

  for (const p of prioridades) {
    for (const consulta of p.consultas) {
      const c = norm(consulta);
      if (c.length >= 8 && corpus.includes(c)) return p;
    }
  }

  let mejor: { p: Prioridad; aciertos: number } | null = null;
  for (const p of prioridades) {
    const nucleo = new Set(
      p.consultas
        .flatMap((c) => norm(c).split(' '))
        .filter((w) => w.length >= 4 && !VACIAS.has(w) && !/^\d+$/.test(w)),
    );
    const aciertos = [...nucleo].filter((w) => corpus.includes(w)).length;
    if (aciertos >= 2 && (!mejor || aciertos > mejor.aciertos)) mejor = { p, aciertos };
  }
  return mejor?.p ?? null;
}

/** Bloque para el prompt: qué cubrir y qué está prohibido mientras no haya validación. */
export function bloquePrioridades(p: Prioridad, marketId: string): string {
  const v = p.validacion;
  const lineas = [
    `PRIORIDAD EDITORIAL DE ${marketId.toUpperCase()} · semáforo ${p.semaforo} · ${p.accion === 'crear' ? 'crear pieza' : `intervenir la URL existente`}`,
  ];
  if (p.url) lineas.push(`URL de trabajo: ${p.url}`);
  if (p.coberturaActual) lineas.push(`Cobertura actual: ${p.coberturaActual}`);
  if (p.novedad) {
    const n = p.novedad;
    lineas.push(
      `Novedad: ${[n.providencia, n.materia].filter(Boolean).join(' — ')}${
        n.publicacionDeclarada ? ` · publicación declarada: ${n.publicacionDeclarada}` : ''
      }`,
    );
    if (n.vigenciaDeclarada) lineas.push(`Vigencia declarada: ${n.vigenciaDeclarada}`);
  }
  if (p.incorporar?.length) lineas.push(`Debe incorporar: ${p.incorporar.join('; ')}.`);
  if ((p.fuentes ?? []).length > 0) {
    lineas.push('Fuentes para enlazar en el artículo:');
    for (const f of p.fuentes ?? []) lineas.push(`- ${f.nombre}${f.url ? ` — ${f.url}` : ' (sin enlace)'} · ${f.tipo}`);
  }

  if (v.estado !== 'validada') {
    lineas.push(
      '',
      `VALIDACIÓN: ${v.estado.toUpperCase()}. ${v.motivo}`,
      'Mientras no esté validada, NO escribas el número de Gaceta como confirmado, ni la fecha efectiva,',
      'ni plazos, ni el detalle de cada medio como obligación. Escribe el marco general, explica qué debe',
      'verificar la pyme y deja el dato exacto señalado como pendiente de confirmación.',
    );
  } else {
    lineas.push(
      '',
      `FUENTE LEÍDA Y VALIDADA: ${v.motivo}`,
      'Puedes afirmar SOLO estos hechos, y cada uno con el artículo que se indica:',
      ...(v.hechos ?? []).map((h) => `- ${h.dato}${h.articulo ? ` (${h.articulo})` : ''}${h.cita ? ` — «${h.cita}»` : ''}`),
    );
    if ((v.noDice ?? []).length > 0) {
      lineas.push('', 'NO se le atribuye a esta norma (aunque circule en resúmenes de terceros):', ...(v.noDice ?? []).map((n) => `- ${n}`));
    }
    lineas.push('', 'Si un dato no está en la lista de hechos, no lo escribas como obligación ni como plazo.');
  }
  if (p.noCrear) {
    lineas.push(
      '',
      'No se crea una URL nueva sobre este tema: el trabajo es mejorar la que ya existe (canibalización sin demanda comprobada).',
    );
  }
  return lineas.join('\n');
}

/** Líneas para el aviso diario: las prioridades se ven aunque la corrida no las trabaje. */
export function prioridadesAlAviso(prioridades: Prioridad[]): string[] {
  if (prioridades.length === 0) return [];
  return prioridades.map((p) => {
    const estado = p.validacion.estado === 'validada' ? '' : ` · validación ${p.validacion.estado}`;
    return `· ${p.semaforo.toUpperCase()} ${p.accion === 'intervenir' ? 'intervenir' : p.accion} — ${p.tema}: ${p.url ?? 'sin URL'}${estado}`;
  });
}

/**
 * La prioridad que manda en la corrida: la intervención más urgente que no se
 * haya trabajado todavía.
 *
 * El radar de Codex decide **qué** tocar; el orden lo fija el semáforo, no el CTR.
 * Una prioridad «mantener» o «crear» no fuerza una intervención, y una consulta
 * ya trabajada no se repite (si no, la misma URL se reescribiría todos los días).
 */
export function prioridadQueManda(
  prioridades: Prioridad[],
  yaTrabajada: (consulta: string) => boolean,
): Prioridad | null {
  const orden: Record<Prioridad['semaforo'], number> = { rojo: 0, amarillo: 1, verde: 2 };
  return (
    [...prioridades]
      .filter((p) => p.accion === 'intervenir' && Boolean(p.url))
      .filter((p) => !p.consultas.some(yaTrabajada))
      .sort((a, b) => orden[a.semaforo] - orden[b.semaforo])[0] ?? null
  );
}
