/**
 * Etapa 1 — Estrategia editorial.
 *
 * Es la capa `ie-estrategia-editorial` aplicada a UNA url, con la evidencia que el
 * sistema ya tiene: Search Console, el inventario del blog y el contenido vivo.
 * Determinista a propósito: aquí no hay modelo, porque todo lo que decide se
 * puede medir. El modelo entra después, en la redacción.
 *
 * Datos de pago: ninguno. DataForSEO está prohibido en el pipeline; Ahrefs solo
 * aporta volumen en la selección diaria, no aquí.
 */

import { clasificarIntencion, type FilaGsc } from '../jobs/atribucion.ts';
import { classifyFunnel, type Funnel } from '../drafts/funnel.ts';
import { ctrEsperado, potencialClics, UMBRAL_POTENCIAL } from '../jobs/decision.ts';

export type ConsultaUrl = {
  query: string;
  clics: number;
  impresiones: number;
  ctr: number;
  posicion: number;
};

export type ContenidoVivo = {
  palabras: number;
  h2: number;
  h3: number;
  tablas: number;
  enlacesInternos: number;
  enlacesExternos: number;
  /** Elementos de lista (li) en el HTML: pista de contenido enumerable. */
  elementosLista: number;
};

export type EvidenciaEtapa1 = {
  market: string;
  url: string;
  /** 90 días: lo que Google ya nos muestra. */
  consultas: ConsultaUrl[];
  /** 90 días anteriores, para saber si sube o baja. */
  consultasPrevias: ConsultaUrl[];
  contenido: ContenidoVivo | null;
  /** Consultas de esta URL que otra URL del blog también atiende. */
  canibalizacion: Array<{ query: string; dueno: string; posicionDueno: number }>;
  /** Publicada hace cuántos días (null si no se sabe). */
  diasPublicada: number | null;
};

export type DecisionEstrategia = 'CREAR' | 'INTERVENIR' | 'MANTENER' | 'DESCARTAR';

export type ActivoDiferencial = 'TABLA' | 'CALCULADORA' | 'CHECKLIST' | 'PLANTILLA' | 'NINGUNO';

export type Prioridad = 'P1' | 'P2' | 'P3';

/**
 * Días mínimos desde la publicación para que CTR y posición signifiquen algo.
 * Antes de eso Google aún está indexando y probando el artículo: intervenir el
 * título con esos datos es adivinar.
 */
/**
 * Días que hay que esperar tras publicar o editar antes de juzgar una página.
 *
 * Estaba fijo en 45 y, sumado al enfriamiento de otros 45, dejaba el radar sin
 * nada que hacer: cualquier edición retiraba la página tres meses. A 21 días hay
 * señal suficiente para decidir y el mercado sigue teniendo cola.
 *   EDITORIAL_MADURACION_DIAS=30  para volver a ser conservador
 */
export const MINIMO_MADURACION_DIAS = Math.max(7, Number(process.env.EDITORIAL_MADURACION_DIAS ?? 21));

/**
 * Días que hay que dejar pasar antes de volver a intervenir la MISMA URL.
 *
 * Vive aquí y en un solo sitio: antes había tres copias del número (el ciclo con
 * 15, el defecto de `marcarEstados` con 45 y el diagnóstico con 45 fijo), así que
 * el motor y el comando que lo explica juzgaban distinto la misma página.
 *   EDITORIAL_COOLDOWN_DIAS=30  para ser más conservador
 */
export const ENFRIAMIENTO_DIAS = Math.max(1, Number(process.env.EDITORIAL_COOLDOWN_DIAS ?? 15));

export type Veredicto = {
  url: string;
  decision: DecisionEstrategia;
  prioridad: Prioridad;
  /** Alcance pedido, en el vocabulario del ciclo. */
  alcance: 'MINIMAL' | 'SECTION' | 'STRUCTURAL' | null;
  intencion: string;
  funnel: Funnel;
  activo: ActivoDiferencial;
  /** Consultas cuya propiedad tiene otra URL: no se reclaman. */
  bloqueadas: Array<{ query: string; dueno: string; posicionDueno: number }>;
  metricas: {
    clics: number;
    impresiones: number;
    ctr: number;
    posicion: number;
    /** Clics/mes que quedarían sobre la mesa si se arregla el snippet o el puesto. */
    potencial: number;
    /** Variación de impresiones frente a los 90 días anteriores (null si no comparable). */
    tendencia: number | null;
  };
  /** Una línea por motivo, en lenguaje llano, con el dato al lado. */
  motivos: string[];
  tituloRecomendado: string | null;
};

const sumar = (cs: ConsultaUrl[]) =>
  cs.reduce(
    (a, c) => ({ clics: a.clics + c.clics, impresiones: a.impresiones + c.impresiones, peso: a.peso + c.impresiones * c.posicion }),
    { clics: 0, impresiones: 0, peso: 0 },
  );

/** Impresiones de una lista de consultas: la unidad de demanda sin datos de pago. */
export const demanda = (cs: ConsultaUrl[]): number => sumar(cs).impresiones;

/**
 * ¿Hay dónde mejorar la extracción? Sin tablas y con muchos elementos de lista,
 * el contenido es enumerable: una tabla es el activo que falta.
 */
export function activoQueFalta(c: ContenidoVivo | null): ActivoDiferencial {
  if (!c) return 'NINGUNO';
  if (c.tablas > 0) return 'NINGUNO';
  if (c.elementosLista >= 6) return 'TABLA';
  return 'NINGUNO';
}

const prioridadDe = (potencial: number, impresiones: number): Prioridad => {
  if (potencial >= 300 || impresiones >= 20000) return 'P1';
  if (potencial >= 100 || impresiones >= 5000) return 'P2';
  return 'P3';
};

/**
 * El veredicto. Reglas explícitas para que se pueda discutir cada una:
 *
 * 1. Sin demanda (menos de 100 impresiones en 90 días) no se justifica trabajar
 *    la consulta: se mantiene, salvo que falte el activo (tabla/checklist) y el
 *    artículo sea largo — entonces es una intervención de formato, P3.
 * 2. Con demanda y CTR muy por debajo del esperado para su puesto: el problema es
 *    el snippet → MINIMAL (título y meta).
 * 3. Con demanda y posición mala (peor que 10): el problema es el contenido →
 *    SECTION o STRUCTURAL.
 * 4. Si rinde lo esperado para su puesto: no se toca.
 * 5. Si la consulta principal tiene dueño en otra URL: no se reclama; queda
 *    bloqueada y se dice.
 */
export function decidirEstrategia(ev: EvidenciaEtapa1): Veredicto {
  const total = sumar(ev.consultas);
  const posicion = total.impresiones > 0 ? total.peso / total.impresiones : 0;
  const ctr = total.impresiones > 0 ? total.clics / total.impresiones : 0;
  const previas = demanda(ev.consultasPrevias);
  const tendencia = previas > 0 ? (total.impresiones - previas) / previas : null;
  const potencial = total.impresiones > 0 ? potencialClics({ clics: total.clics, impresiones: total.impresiones, ctr, posicion }) : 0;
  const esperado = posicion > 0 ? ctrEsperado(posicion) : 0;

  const principal = [...ev.consultas].sort((a, b) => b.impresiones - a.impresiones)[0];
  const texto = `${principal?.query ?? ''} ${ev.url}`;
  const { funnel } = classifyFunnel(texto);
  const intencion = clasificarIntencion(texto);
  const activo = activoQueFalta(ev.contenido);
  const bloqueadas = ev.canibalizacion.filter((c) => c.query.toLowerCase() === (principal?.query ?? '').toLowerCase());

  const motivos: string[] = [];
  let decision: DecisionEstrategia = 'MANTENER';
  let alcance: Veredicto['alcance'] = null;

  // Un articulo recien publicado no tiene senal. «certifica» tenia 4 dias y el
  // agente ya pedia intervenir su titulo porque el CTR era 0: todavia no estaba
  // indexado. Antes de mirar CTR o posicion se comprueba la edad.
  if (ev.diasPublicada !== null && ev.diasPublicada < MINIMO_MADURACION_DIAS) {
    return {
      url: ev.url,
      decision: 'MANTENER',
      prioridad: 'P3',
      alcance: null,
      intencion,
      funnel,
      activo,
      bloqueadas,
      metricas: {
        clics: Math.round(total.clics),
        impresiones: Math.round(total.impresiones),
        ctr,
        posicion,
        potencial,
        tendencia,
      },
      motivos: [
        `lleva ${ev.diasPublicada} días desde el último cambio (publicación o edición) y la ventana de maduración es de 0 a ${MINIMO_MADURACION_DIAS}: todavía no hay señal, así que CTR ${(ctr * 100).toFixed(2)} %, posición ${posicion.toFixed(1)} y ${Math.round(total.impresiones)} impresiones no dicen nada`,
        `vuelve al ciclo en ${MINIMO_MADURACION_DIAS - ev.diasPublicada} días: antes, cualquier «arreglo» sería a ciegas`,
      ],
      tituloRecomendado: null,
    };
  }

  // El orden importa. Primero se descarta que haya un problema de contenido o de
  // fragmento; solo si el rendimiento ya es el esperado se concluye «no tocar».
  const hayOportunidad = potencial >= UMBRAL_POTENCIAL;
  const ctrHundido = esperado > 0 && ctr < esperado * 0.4 && total.impresiones >= 500;
  // Entre el 40 % y el 70 % de lo esperado no había rama: una URL con 66.000
  // impresiones y CTR a la mitad caía en «demanda casi nula», que es falso. Si
  // el CTR está por debajo de lo que corresponde al puesto, hay clics que
  // recuperar y el fragmento es la primera hipótesis.
  const ctrBajo = esperado > 0 && ctr < esperado * 0.7 && total.impresiones >= 500;
  const posicionMala = posicion > 10 && total.impresiones >= 500;
  const rinde = esperado > 0 && ctr >= esperado * 0.7 && posicion <= 10 && total.impresiones >= 500;

  if (posicionMala) {
    decision = 'INTERVENIR';
    alcance = 'STRUCTURAL';
    motivos.push(
      `posición ${posicion.toFixed(1)} con ${Math.round(total.impresiones)} impresiones: el contenido no responde lo que Google espera`,
    );
    if (hayOportunidad) motivos.push(`${potencial} clics/mes sobre la mesa`);
  } else if (ctrHundido || ctrBajo) {
    decision = 'INTERVENIR';
    alcance = 'MINIMAL';
    motivos.push(
      ctrHundido
        ? `CTR ${(ctr * 100).toFixed(2)} % frente a ${(esperado * 100).toFixed(2)} % esperado para la posición ${posicion.toFixed(1)}: el fragmento está hundido`
        : `CTR ${(ctr * 100).toFixed(2)} % frente a ${(esperado * 100).toFixed(2)} % esperado para la posición ${posicion.toFixed(1)}: el fragmento deja clics sobre la mesa`,
    );
    if (hayOportunidad) motivos.push(`${potencial} clics/mes sobre la mesa`);
  } else if (rinde) {
    motivos.push(
      `rinde lo esperado: CTR ${(ctr * 100).toFixed(2)} % con ${(esperado * 100).toFixed(2)} % esperado en posición ${posicion.toFixed(1)}`,
    );
  } else {
    motivos.push(
      `demanda insuficiente para concluir: ${Math.round(total.impresiones)} impresiones en 90 días (${(total.impresiones / 90).toFixed(1)} al día) y ${potencial} clics/mes de potencial`,
    );
    if (activo !== 'NINGUNO' && (ev.contenido?.palabras ?? 0) >= 1500) {
      decision = 'INTERVENIR';
      alcance = 'SECTION';
      motivos.push(
        `${ev.contenido?.palabras} palabras y ${ev.contenido?.tablas} tablas: falta ${activo.toLowerCase()} para que el contenido se pueda extraer`,
      );
      motivos.push('no se toca el título ni el snippet: no hay clics que recuperar');
    } else {
      motivos.push('tampoco hay una brecha de formato que justifique tocarla: se mantiene');
    }
  }

  if (bloqueadas.length > 0) {
    motivoBloqueo(bloqueadas, motivos);
  }

  if (tendencia !== null) {
    motivos.push(`tendencia de impresiones frente a los 90 días anteriores: ${tendencia >= 0 ? '+' : ''}${(tendencia * 100).toFixed(0)} %`);
  } else {
    motivos.push('sin ventana anterior comparable (el artículo es reciente): no hay tendencia medible');
  }

  return {
    url: ev.url,
    decision,
    prioridad: decision === 'INTERVENIR' ? prioridadDe(potencial, total.impresiones) : 'P3',
    alcance,
    intencion,
    funnel,
    activo,
    bloqueadas,
    metricas: {
      clics: Math.round(total.clics),
      impresiones: Math.round(total.impresiones),
      ctr,
      posicion,
      potencial,
      tendencia,
    },
    motivos,
    tituloRecomendado: decision === 'MANTENER' ? null : (principal?.query ?? null),
  };
}

function motivoBloqueo(bloqueadas: EvidenciaEtapa1['canibalizacion'], motivos: string[]): void {
  for (const b of bloqueadas) {
    motivos.push(
      `«${b.query}» ya tiene dueño (${b.dueno}, posición ${b.posicionDueno.toFixed(1)}): no se reclama desde esta URL`,
    );
  }
}

/** Documento en el formato aprobado para revisión editorial. */
export function renderEstrategia(v: Veredicto, ev: EvidenciaEtapa1): string {
  const c = ev.contenido;
  const lineas = [
    `## ETAPA 1 — Estrategia editorial`,
    '',
    `### Veredicto: ${v.decision}${v.alcance ? ` (alcance ${v.alcance})` : ''}`,
    '',
    '| Campo | Valor |',
    '|---|---|',
    `| Decisión | **${v.decision}** |`,
    `| Prioridad | **${v.prioridad}** |`,
    `| Intención de búsqueda | ${v.intencion} |`,
    `| Etapa del funnel | ${v.funnel} |`,
    `| Activo diferencial | ${v.activo === 'NINGUNO' ? 'ninguno: no falta pieza' : v.activo.toLowerCase()} |`,
    `| Canibalización | ${v.bloqueadas.length > 0 ? `**${v.bloqueadas.length} consulta(s) bloqueada(s)** por URL con dueño` : 'sin riesgo detectado'} |`,
    '',
    '### Evidencia (Search Console y contenido vivo)',
    '',
    '| Dato | Valor |',
    '|---|---|',
    `| Clics 90 días | ${v.metricas.clics} |`,
    `| Impresiones 90 días | ${v.metricas.impresiones} |`,
    `| CTR | ${(v.metricas.ctr * 100).toFixed(2)} % |`,
    `| Posición media ponderada | ${v.metricas.posicion.toFixed(1)} |`,
    `| Potencial estimado | ${v.metricas.potencial} clics/mes |`,
    c
      ? `| Contenido | ${c.palabras} palabras · ${c.h2} H2 · ${c.h3} H3 · **${c.tablas} tablas** · ${c.enlacesInternos} enlaces internos · ${c.enlacesExternos} externos |`
      : '| Contenido | no se pudo leer |',
    '',
    '### Motivos',
    '',
    ...v.motivos.map((m) => `- ${m}`),
    '',
  ];
  return lineas.join('\n');
}
