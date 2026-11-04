/**
 * Política de trabajo del día.
 *
 * Regla del negocio: el blog tiene que verse vivo. Si no hay hueco real para
 * publicar, se optimiza una entrada existente. Nunca un día en blanco por
 * comodidad, nunca un artículo nuevo porque sí.
 *
 * Determinista y sin modelo: decide con datos y deja el motivo escrito.
 */

export type TipoTrabajo = 'PUBLICAR' | 'OPTIMIZAR' | 'NADA';

export type OportunidadDia = {
  decision: string;
  prioridad: number;
  url: string | null;
  query: string;
  volumen: number | null;
  impresiones: number;
  ctr: number;
  posicion: number;
};

export type EntradaInventario = {
  url: string;
  slug: string;
  title: string;
  /** Última modificación en WordPress (ISO). Sin fecha, cuenta como vieja. */
  modified?: string;
};

export type Seleccion = {
  tipo: TipoTrabajo;
  url?: string;
  query?: string;
  motivo: string;
  /** Días que faltan para que la URL intervenida salga del enfriamiento. */
  esperaDias?: number;
};

export type EntradaSeleccion = {
  oportunidades: OportunidadDia[];
  inventario: EntradaInventario[];
  /** url → fecha ISO de la última intervención. */
  intervenidas: Map<string, string>;
  hoy: Date;
  cooldownDias?: number;
  /** Impresiones mínimas para considerar que hay hueco real de contenido nuevo. */
  umbralPublicar?: number;
};

const diasDesde = (iso: string, hoy: Date): number =>
  Math.floor((hoy.getTime() - new Date(iso).getTime()) / 86_400_000);

/**
 * Elige el trabajo del día con este orden:
 *
 * 1. PUBLICAR  si hay una consulta con demanda real y ninguna URL que la cubra.
 * 2. OPTIMIZAR la oportunidad de mayor brecha (impresiones sin clics).
 * 3. OPTIMIZAR la entrada más antigua sin tocar: el blog se mantiene al día.
 * 4. NADA      solo si todo el inventario está en enfriamiento.
 */
export function elegirTrabajoDelDia(entrada: EntradaSeleccion): Seleccion {
  const cooldown = entrada.cooldownDias ?? 15;
  const umbral = entrada.umbralPublicar ?? 500;

  const enEspera = (url: string): number | null => {
    const ultimo = entrada.intervenidas.get(url);
    if (!ultimo) return null;
    const dias = diasDesde(ultimo, entrada.hoy);
    return dias < cooldown ? cooldown - dias : null;
  };

  // 1. Hueco real: consulta con demanda y sin URL propia que la responda.
  const huecos = entrada.oportunidades
    .filter((o) => o.decision === 'CREAR_CON_ACTIVO' || o.decision === 'INVESTIGAR')
    .filter((o) => (o.volumen ?? 0) >= umbral || o.impresiones >= umbral)
    .sort((a, b) => b.prioridad - a.prioridad);
  const hueco = huecos[0];
  if (hueco) {
    return {
      tipo: 'PUBLICAR',
      query: hueco.query,
      motivo: `hueco real: «${hueco.query}» con ${(hueco.volumen ?? hueco.impresiones).toLocaleString('es-MX')} de demanda y ninguna URL propia que la cubra`,
    };
  }

  // 2. Optimizar lo que ya tiene demanda y no rinde.
  const mejorables = entrada.oportunidades
    .filter((o) => o.decision === 'INTERVENIR' && o.url !== null)
    .filter((o) => enEspera(o.url as string) === null)
    .sort((a, b) => b.prioridad - a.prioridad);
  const mejorable = mejorables[0];
  if (mejorable?.url) {
    return {
      tipo: 'OPTIMIZAR',
      url: mejorable.url,
      query: mejorable.query,
      motivo: `${mejorable.impresiones.toLocaleString('es-MX')} impresiones con CTR ${(mejorable.ctr * 100).toFixed(2)} % · posición ${mejorable.posicion.toFixed(1)}`,
    };
  }

  // 3. Refresco por antigüedad: el blog no se queda quieto aunque no haya picos.
  const candidatas = entrada.inventario
    .filter((i) => enEspera(i.url) === null)
    .sort((a, b) => {
      const fa = a.modified ? new Date(a.modified).getTime() : 0;
      const fb = b.modified ? new Date(b.modified).getTime() : 0;
      return fa - fb;
    });
  const vieja = candidatas[0];
  if (vieja) {
    const meses = vieja.modified ? Math.floor(diasDesde(vieja.modified, entrada.hoy) / 30) : null;
    return {
      tipo: 'OPTIMIZAR',
      url: vieja.url,
      query: vieja.title.toLowerCase().replace(/[^a-z0-9áéíóúñ ]/g, '').trim(),
      motivo: meses === null ? 'refresco: entrada sin fecha de modificación' : `refresco por antigüedad: ${meses} mes(es) sin tocarse`,
    };
  }

  // 4. Todo en enfriamiento.
  const esperas = [...entrada.intervenidas.keys()].map(enEspera).filter((d): d is number => d !== null);
  return {
    tipo: 'NADA',
    motivo: 'todas las entradas están en el enfriamiento de 15 días',
    ...(esperas.length > 0 ? { esperaDias: Math.min(...esperas) } : {}),
  };
}
