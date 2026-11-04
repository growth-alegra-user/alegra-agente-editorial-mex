/**
 * M1 — Decisión por consulta.
 *
 * Una sola decisión manda: la consulta y SU url. Si la primera consulta del
 * mercado ya está sana, no se toca: se baja a la siguiente hasta encontrar algo
 * que de verdad necesite trabajo. Nada de esto escribe en WordPress.
 */

export type Evidencia = { clics: number; impresiones: number; ctr: number; posicion: number };

export type Accion =
  | 'OPTIMIZAR_MINIMAL'
  | 'OPTIMIZAR_SECTION'
  | 'OPTIMIZAR_STRUCTURAL'
  | 'CREAR'
  | 'RESOLVER_CANIBALIZACION'
  | 'NO_ACTION';

export type Candidata = {
  query: string;
  /** URL propia que posiciona por la consulta, si existe. */
  url: string | null;
  evidencia: Evidencia | null;
  /** Otra URL nuestra compite por la misma consulta. */
  canibaliza?: boolean;
  /** Error normativo o factual con fuente: única vía para tocar la zona intocable. */
  errorFactual?: { fuente: string; dato: string; motivo: string };
};

/**
 * Clics recuperables al mes si la URL rinde lo esperado para su posición.
 * Es el número que usan los agentes de SAD/IE en sus avisos
 * («potencial ≈ 570 clics/mes») y el mejor criterio para ordenar el trabajo.
 */
export function potencialClics(e: Evidencia): number {
  return Math.max(0, Math.round(e.impresiones * ctrEsperado(e.posicion) - e.clics));
}

export type Decision = {
  query: string;
  url: string | null;
  accion: Accion;
  alcance: 'MINIMAL' | 'SECTION' | 'STRUCTURAL' | null;
  motivo: string;
  evidencia: Evidencia | null;
  /** Clics/mes que se pueden recuperar con esta intervención (0 si no aplica). */
  potencialClics: number;
};

/**
 * Mínimo de clics recuperables al mes para gastar tokens. Por debajo no se
 * toca: el trabajo cuesta más de lo que devuelve.
 */
export const UMBRAL_POTENCIAL = 100;

/** CTR que deberíamos esperar según la posición (acordado con el equipo). */
export function ctrEsperado(posicion: number): number {
  if (posicion <= 3) return 0.03;
  if (posicion <= 10) return 0.02;
  if (posicion <= 20) return 0.01;
  return 0.005;
}

/** ¿La URL está en la zona donde no se toca? */
export function esIntocable(e: Evidencia): boolean {
  return e.posicion <= 3 && e.ctr >= ctrEsperado(e.posicion);
}

/**
 * Decide una consulta. Regla de oro: si ya posiciona bien, NO se optimiza.
 */
export function decidir(c: Candidata): Decision {
  const base = { query: c.query, url: c.url, evidencia: c.evidencia };

  if (c.errorFactual) {
    return {
      ...base,
      accion: 'OPTIMIZAR_MINIMAL',
      alcance: 'MINIMAL',
      potencialClics: c.evidencia ? potencialClics(c.evidencia) : 0,
      motivo: `error factual con fuente oficial (${c.errorFactual.fuente}): ${c.errorFactual.dato}`,
    };
  }

  if (c.canibaliza) {
    return {
      ...base,
      accion: 'RESOLVER_CANIBALIZACION',
      alcance: null,
      potencialClics: c.evidencia ? potencialClics(c.evidencia) : 0,
      motivo: 'otra URL propia compite por esta consulta: se resuelve antes de escribir',
    };
  }

  if (!c.url) {
    return { ...base, accion: 'CREAR', alcance: null, potencialClics: 0, motivo: 'ninguna URL propia cubre la consulta y no hay canibalización' };
  }

  if (!c.evidencia) {
    return { ...base, accion: 'NO_ACTION', alcance: null, potencialClics: 0, motivo: 'la URL existe pero no hay datos page+query: no se reescribe a ciegas' };
  }

  const { posicion, ctr } = c.evidencia;
  const esperado = ctrEsperado(posicion);
  const recuperables = potencialClics(c.evidencia);

  if (posicion <= 3) {
    if (ctr >= esperado) {
      return {
        ...base,
        accion: 'NO_ACTION',
        alcance: null,
        potencialClics: 0,
        motivo: `posición ${posicion} con CTR ${(ctr * 100).toFixed(2)} % (esperado ${(esperado * 100).toFixed(1)} %): está ganando, no se toca`,
      };
    }
    return {
      ...base,
      accion: 'OPTIMIZAR_MINIMAL',
      alcance: 'MINIMAL',
      potencialClics: recuperables,
      motivo:
        recuperables < UMBRAL_POTENCIAL
          ? `posición ${posicion} con CTR bajo, pero solo ${recuperables} clics recuperables al mes (< ${UMBRAL_POTENCIAL}): no compensa`
          : `posición ${posicion} con CTR ${(ctr * 100).toFixed(2)} % muy por debajo del ${(esperado * 100).toFixed(1)} % esperado: solo title y meta`,
    };
  }

  if (posicion <= 10) {
    if (ctr >= esperado) {
      return { ...base, accion: 'NO_ACTION', alcance: null, potencialClics: 0, motivo: `posición ${posicion} con CTR sano: no se toca` };
    }
    return {
      ...base,
      accion: 'OPTIMIZAR_MINIMAL',
      alcance: 'MINIMAL',
      potencialClics: recuperables,
      motivo: `posición ${posicion} con CTR ${(ctr * 100).toFixed(2)} % bajo el ${(esperado * 100).toFixed(1)} % esperado: title, meta y primer párrafo`,
    };
  }

  if (posicion <= 20) {
    return {
      ...base,
      accion: 'OPTIMIZAR_SECTION',
      alcance: 'SECTION',
      potencialClics: potencialClics(c.evidencia),
      motivo: `posición ${posicion}: falta cubrir una subintención concreta`,
    };
  }

  return {
    ...base,
    accion: 'OPTIMIZAR_STRUCTURAL',
    alcance: 'STRUCTURAL',
    potencialClics: potencialClics(c.evidencia),
    motivo: `posición ${posicion}: el contenido no compite, se rehace con plan explícito`,
  };
}

/**
 * Recorre el mercado y devuelve la primera consulta que de verdad necesita
 * trabajo. Si la mejor ya está sana, baja a la siguiente: el día no se cierra
 * en blanco por una sola consulta.
 */
export function elegirDelMercado(candidatas: Candidata[]): { decision: Decision; descartadas: Decision[] } {
  const descartadas: Decision[] = [];
  // Primero el que más clics puede recuperar, no el que más impresiones tiene.
  const ordenadas = [...candidatas].sort(
    (a, b) => (b.evidencia ? potencialClics(b.evidencia) : 0) - (a.evidencia ? potencialClics(a.evidencia) : 0),
  );
  for (const c of ordenadas) {
    const d = decidir(c);
    // No basta con que «haya algo que hacer»: tiene que compensar los tokens.
    if (d.accion === 'CREAR' || (d.accion !== 'NO_ACTION' && d.potencialClics >= UMBRAL_POTENCIAL)) {
      return { decision: d, descartadas };
    }
    descartadas.push(d);
  }
  const ultima = candidatas[0];
  return {
    decision: {
      query: ultima?.query ?? '',
      url: ultima?.url ?? null,
      accion: 'NO_ACTION',
      alcance: null,
      potencialClics: 0,
      motivo:
        candidatas.length === 0
          ? 'el mercado no devolvió candidatas'
          : `las ${candidatas.length} consultas del mercado están sanas o sin datos: nada que intervenir hoy`,
      evidencia: null,
    },
    descartadas,
  };
}

/** ¿Esta decisión autoriza gastar tokens? */
export function autorizaTrabajo(d: Decision): boolean {
  if (d.accion === 'NO_ACTION' || d.accion === 'RESOLVER_CANIBALIZACION') return false;
  if (d.accion === 'CREAR') return true;
  return d.potencialClics >= UMBRAL_POTENCIAL;
}

/** Explica por qué una decisión no autoriza trabajo (para el aviso). */
export function porQueNo(d: Decision): string {
  if (d.accion === 'CREAR') return 'autorizado';
  if (d.potencialClics < UMBRAL_POTENCIAL) {
    return `solo ${d.potencialClics} clics recuperables al mes (< ${UMBRAL_POTENCIAL})`;
  }
  return d.motivo;
}
