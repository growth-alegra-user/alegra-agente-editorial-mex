/**
 * Las dos colas de trabajo del día.
 *
 * A · Intervenir: URLs que ya reciben impresiones y rinden por debajo de lo que
 *    corresponde a su posición. La unidad es la página, no la consulta: una
 *    misma consulta la atienden varias URLs y solo una recibe el tráfico.
 *
 * B · Crear: consultas con demanda y sin dueño. Si ninguna página del blog
 *    acumula impresiones por esa consulta, la demanda está libre y ahí cabe una
 *    URL nueva.
 *
 * La prioridad de A son clics al mes recuperables; la de B, las impresiones de
 * la consulta. No se comparan entre sí: cada cola ordena a los suyos y el turno
 * se decide por la regla de rotación.
 */

import type { FilaParetoConEstado } from './pareto.ts';

export type Turno = 'INTERVENIR' | 'CREAR';

export type Candidato = {
  tipo: Turno;
  /** Keyword de trabajo: la consulta que más impresiones aporta (A) o la libre (B). */
  query: string;
  /** Solo en intervención: la URL que se trabaja. */
  url?: string;
  impresiones: number;
  clics: number;
  ctr: number;
  posicion: number;
  /** Clics/mes recuperables (A) o impresiones de la demanda libre (B). */
  prioridad: number;
  motivo: string;
};

/**
 * Cola A: solo URLs libres (ni en frío ni pendientes de auditoría) y con
 * potencial real. `enEnfriamiento` son las que todavía están dentro de la
 * ventana de 45 días: no compiten. Una página intervenida hace más tiempo
 * vuelve a la cola — antes la lista incluía todo lo trabajado alguna vez y la
 * página quedaba vetada para siempre.
 */
export function colaDeIntervencion(
  pareto: FilaParetoConEstado[],
  o: { enEnfriamiento: Set<string>; max?: number; potencialMinimo?: number },
): Candidato[] {
  const max = o.max ?? 12;
  const minimo = o.potencialMinimo ?? 20;
  const enFrio = new Set([...o.enEnfriamiento].map((u) => u.replace(/\/+$/, '').toLowerCase()));
  return pareto
    .filter((p) => p.estado === 'libre')
    .filter((p) => p.potencial >= minimo)
    .filter((p) => !enFrio.has(p.url.replace(/\/+$/, '').toLowerCase()))
    .slice(0, max)
    .map((p) => ({
      tipo: 'INTERVENIR' as const,
      query: p.consultaTop,
      url: p.url,
      impresiones: p.impresiones,
      clics: p.clics,
      ctr: p.ctr,
      posicion: p.posicion,
      prioridad: p.potencial,
      motivo: `${p.potencial} clics/mes sobre la mesa: CTR ${(p.ctr * 100).toFixed(2)} % en posición ${p.posicion.toFixed(1)}`,
    }));
}

/**
 * Cola B: consultas con demanda y sin dueño. `duenio` devuelve las impresiones
 * máximas que alguna URL del blog recibe por esa consulta (0 si ninguna).
 */
export function colaDeCreacion(
  consultas: Array<{ query: string; impressions: number; clicks: number; ctr: number; position: number }>,
  o: { duenio: (consulta: string) => number; yaTrabajadas: Set<string>; max?: number; impresionesMinimas?: number; maximoDuenio?: number },
): Candidato[] {
  const max = o.max ?? 12;
  const minimo = o.impresionesMinimas ?? 500;
  const topeDuenio = o.maximoDuenio ?? 200;
  return consultas
    .filter((c) => c.impressions >= minimo)
    .filter((c) => o.duenio(c.query) < topeDuenio)
    .filter((c) => !o.yaTrabajadas.has(c.query.toLowerCase()))
    .slice(0, max)
    .map((c) => ({
      tipo: 'CREAR' as const,
      query: c.query,
      impresiones: c.impressions,
      clics: c.clicks,
      ctr: c.ctr,
      posicion: c.position,
      prioridad: c.impressions,
      motivo: `${c.impressions.toLocaleString('es-MX')} impresiones sin dueño: ninguna URL del blog las atiende`,
    }));
}

export type DecisionTurno = { turno: Turno; motivo: string } | null;

/**
 * Rotación: tres intervenciones seguidas piden una creación; dos creaciones
 * seguidas piden una intervención. En cualquier otro caso manda la cola que
 * tenga más candidatas, porque las prioridades de A y B no son comparables.
 */
export function elegirTurno(o: {
  intervencionesSeguidas: number;
  creacionesSeguidas: number;
  candidatasA: number;
  candidatasB: number;
  rachaMaximaIntervenir?: number;
  rachaMaximaCrear?: number;
}): DecisionTurno {
  const topeA = o.rachaMaximaIntervenir ?? 3;
  const topeB = o.rachaMaximaCrear ?? 2;

  if (o.candidatasA === 0 && o.candidatasB === 0) return null;
  if (o.candidatasB === 0) return { turno: 'INTERVENIR', motivo: 'la cola de creación está vacía' };
  if (o.candidatasA === 0) return { turno: 'CREAR', motivo: 'la cola de intervención está vacía' };

  if (o.intervencionesSeguidas >= topeA) {
    return { turno: 'CREAR', motivo: `${o.intervencionesSeguidas} intervenciones seguidas: toca crear` };
  }
  if (o.creacionesSeguidas >= topeB) {
    return { turno: 'INTERVENIR', motivo: `${o.creacionesSeguidas} creaciones seguidas: toca intervenir` };
  }
  return o.candidatasA >= o.candidatasB
    ? { turno: 'INTERVENIR', motivo: `la cola de intervención pesa más (${o.candidatasA} vs ${o.candidatasB})` }
    : { turno: 'CREAR', motivo: `la cola de creación pesa más (${o.candidatasB} vs ${o.candidatasA})` };
}
