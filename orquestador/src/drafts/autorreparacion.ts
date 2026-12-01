/**
 * Autorreparación: cuando una validación falla, el agente no se detiene.
 * Pide una corrección quirúrgica de lo que falta, no un artículo nuevo.
 */

export type Falta = { id: string; nivel: string; descripcion?: string };
export type Intento = { n: number; error: string[]; tokens?: number; modelo?: 'principal' | 'barato' };

export type OpcionesReparacion = {
  /** Fallos bloqueantes del primer intento. */
  faltantes: Falta[];
  /** Otros errores (SEO, forma) que también deben corregirse. */
  errores?: string[];
  /** Activos que el plan prohíbe tocar. */
  protegidos?: string[];
  maxIntentos?: number;
  /** Presupuesto restante; si aprieta, se usa el generador barato. */
  presupuestoRestante?: number;
  costePorIntento?: number;
};

const NIVEL: Record<string, string> = {
  MUST_COVER: 'OBLIGATORIO',
  SHOULD_COVER: 'recomendado',
  CONDITIONAL: 'si aplica',
};

const PESO: Record<string, number> = { MUST_COVER: 0, SHOULD_COVER: 1, CONDITIONAL: 2 };

/**
 * Instrucción que recibe el modelo en el segundo intento. Es deliberadamente
 * corta: describe sólo lo que falta y prohíbe reescribir lo que ya funciona.
 * Los MUST_COVER van primero y se declaran bloqueantes: son los que impiden
 * publicar, y mezclarlos con los recomendados hace que el modelo reparta
 * esfuerzo donde no cambia la decisión.
 */
export function instruccionReparacion(o: OpcionesReparacion): string {
  const faltan = [...o.faltantes]
    .sort((a, b) => (PESO[a.nivel] ?? 9) - (PESO[b.nivel] ?? 9))
    .map((f) => `- ${f.id} (${NIVEL[f.nivel] ?? f.nivel})${f.descripcion ? `: ${f.descripcion}` : ''}`);
  const obligatorios = o.faltantes.filter((f) => f.nivel === 'MUST_COVER');
  const errores = (o.errores ?? []).map((e) => `- ${e}`);
  const protegidos = o.protegidos ?? [];
  return [
    'CORRECCIÓN PUNTUAL — el artículo ya está escrito y NO se reescribe.',
    '',
    ...(obligatorios.length > 0
      ? [
          `BLOQUEANTES (${obligatorios.length}): sin estos el artículo no se publica.`,
          ...obligatorios.map((f) => `- ${f.id}${f.descripcion ? `: ${f.descripcion}` : ''}`),
          '',
        ]
      : []),
    'Falta cubrir:',
    ...faltan,
    ...(errores.length > 0 ? ['', 'Corrige también:', ...errores] : []),
    '',
    'Cómo hacerlo:',
    '- Añade o ajusta únicamente las secciones necesarias para cubrir lo que falta.',
    '- Conserva el resto del artículo tal como está: títulos, tablas, listas, ejemplos y enlaces.',
    '- Cada dato nuevo debe apoyarse en una fuente verificable (el portal oficial del mercado o, en una comparativa, la página del producto) y decir su vigencia.',
    ...(protegidos.length > 0 ? ['', 'No toques estos bloques:', ...protegidos.map((p) => `- ${p}`)] : []),
    '',
    'Devuelve el artículo completo con la corrección integrada, sin comentarios.',
  ].join('\n');
}

/** ¿Queda presupuesto para otro intento? */
export function puedeReintentar(o: OpcionesReparacion, intentosHechos: number): boolean {
  const max = o.maxIntentos ?? 3;
  if (intentosHechos >= max) return false;
  if (o.presupuestoRestante === undefined) return true;
  return o.presupuestoRestante >= (o.costePorIntento ?? 0);
}

/** Generador barato cuando el presupuesto aprieta — no por ir último. */
export function generadorPara(o: OpcionesReparacion, _intentosHechos: number): 'principal' | 'barato' {
  // Antes el último intento iba siempre con el modelo barato «para no quedarse
  // sin créditos». Medido en el rechazo de ve-libro-diario (2026-11-13): el
  // intento 3 con el barato empeoró el artículo (4 fallos frente a 1 del
  // intento 2). Se decide por presupuesto, no por número de intento.
  if (process.env.EDITORIAL_REPARACION_BARATA === '1') return 'barato';
  if (o.presupuestoRestante !== undefined && o.costePorIntento !== undefined) {
    return o.presupuestoRestante < o.costePorIntento * 1.2 ? 'barato' : 'principal';
  }
  return 'principal';
}

export type ResultadoReparacion<T> = {
  ok: boolean;
  valor: T;
  intentos: Intento[];
  agotado: boolean;
  motivo: string;
};

/**
 * Bucle: generar → validar → si falla, corregir sólo lo que falta → repetir.
 * Nunca lanza: devuelve el mejor resultado y si se agotaron los intentos.
 */
export async function repararHastaAprobar<T>(e: {
  /**
   * `contexto` lleva lo que falta en ese momento: el ciclo lo usa para reparar
   * solo las secciones que faltan en vez de reescribir el artículo entero.
   */
  generar: (
    instruccion: string,
    intento: number,
    modelo: 'principal' | 'barato',
    contexto: { faltantes: Falta[]; errores: string[] },
  ) => Promise<T>;
  validar: (valor: T) => Promise<{ ok: boolean; faltantes?: Falta[]; errores?: string[] }>;
  iniciales: OpcionesReparacion;
}): Promise<ResultadoReparacion<T>> {
  const o = e.iniciales;
  const intentos: Intento[] = [];
  let instruccion = '';
  let ultimo: T | undefined;
  let faltantes = o.faltantes;
  let errores = o.errores ?? [];

  for (let n = 1; n <= (o.maxIntentos ?? 3); n += 1) {
    const modelo = generadorPara(o, n - 1);
    ultimo = await e.generar(instruccion, n, modelo, { faltantes, errores });
    const v = await e.validar(ultimo);
    intentos.push({
      n,
      error: [...(v.faltantes ?? []).map((f) => f.id), ...(v.errores ?? [])],
      modelo,
    });
    if (v.ok) {
      return { ok: true, valor: ultimo, intentos, agotado: false, motivo: `aprobado en el intento ${n}` };
    }
    faltantes = v.faltantes ?? faltantes;
    errores = v.errores ?? errores;
    if (!puedeReintentar({ ...o, faltantes, errores }, n)) {
      const fallos = (v.faltantes ?? []).map((f) => f.id).concat(v.errores ?? []);
      return { ok: false, valor: ultimo, intentos, agotado: true, motivo: `no pasó tras ${n} intento(s): ${fallos.join(', ')}` };
    }
    instruccion = instruccionReparacion({ ...o, faltantes, errores });
  }

  return {
    ok: false,
    valor: ultimo as T,
    intentos,
    agotado: true,
    motivo: `no pasó tras ${intentos.length} intento(s): ${intentos.at(-1)?.error.join(', ') ?? ''}`,
  };
}
