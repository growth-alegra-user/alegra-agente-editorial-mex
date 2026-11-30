/**
 * Pareto de oportunidad por mercado.
 *
 * El plan editorial en Excel envejece el día que se guarda y no cubre los tres
 * mercados. Esto calcula lo mismo desde la fuente que el agente ya paga (Search
 * Console) cada vez que se pide: qué URLs concentran los clics que se están
 * perdiendo hoy, en qué estado están (libres, en enfriamiento, auditadas) y cuál
 * sería el potencial de cada una.
 *
 * Es la misma métrica que usa el selector (`potencialClics`), para que el informe
 * y la decisión del agente no hablen idiomas distintos.
 */

// La curva de CTR esperado es la acordada con el equipo editorial (2 % en
// posiciones 4-10), la misma que usa la etapa 1. Con la curva realista de
// `seleccion` el potencial salía inflado y la cola proponía páginas que la
// etapa 1 luego declaraba «rinde lo esperado»: dos varas para lo mismo.
// La misma normalización que usa el resto del ciclo: `normalizarUrl` quita
// barras finales, mayúsculas y parámetros de ruido. Antes cada módulo tenía su
// propia versión y la clave de una intervención (`.../slug/`) no coincidía con
// la de la página (`.../slug`), con lo que el enfriamiento nunca se aplicaba.
import { ctrEsperado } from './decision.ts';
import { ENFRIAMIENTO_DIAS } from '../editorial/estrategia.ts';
import { normalizarUrl } from '../core/urls.ts';

export type FilaGsc = {
  /** El conector devuelve page/query; `keys` se acepta por si llega en crudo. */
  page?: string;
  query?: string;
  keys?: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

const urlDe = (f: FilaGsc): string => f.page ?? f.keys?.[0] ?? '';
const consultaDe = (f: FilaGsc): string => f.query ?? f.keys?.[1] ?? '';

export type FilaPareto = {
  url: string;
  impresiones: number;
  clics: number;
  ctr: number;
  /** Posición media ponderada por impresiones. */
  posicion: number;
  /** Consulta con más impresiones de esa URL. */
  consultaTop: string;
  consultas: number;
  /** Clics al mes que se pueden recuperar si la URL rinde lo esperado. */
  potencial: number;
  /** Qué tan por debajo está del CTR esperado para su posición (0-1). */
  brecha: number;
};

export type EstadoUrl = 'libre' | 'en-frio' | 'auditar' | 'sin-datos';

export type FilaParetoConEstado = FilaPareto & {
  estado: EstadoUrl;
  /** Días que faltan para que venza el enfriamiento, si aplica. */
  esperaDias?: number;
  /** Fecha en que quedó libre, si está en frío. */
  libreEl?: string;
};

const norm = (u: string): string => normalizarUrl(u);

/**
 * Agrupa por URL y ordena por potencial. Una URL entra si tiene las impresiones
 * mínimas: por debajo de eso el CTR es ruido y la oportunidad no es real.
 */
export function construirPareto(
  filas: FilaGsc[],
  o: { minimoImpresiones?: number; top?: number; dias?: number; host?: string } = {},
): FilaPareto[] {
  const minimo = o.minimoImpresiones ?? 500;
  const dias = o.dias ?? 28;
  const porUrl = new Map<string, { impresiones: number; clics: number; ponderada: number; consultas: number; top: string; topImp: number }>();

  for (const f of filas) {
    const url = urlDe(f);
    const consulta = consultaDe(f);
    if (!url || !/^https?:/i.test(url)) continue;
    // Solo el blog del mercado: una propiedad de dominio trae también la web
    // comercial y el centro de ayuda, que no se intervienen aquí.
    if (o.host && !url.includes(`//${o.host}/`) && !url.includes(`//www.${o.host}/`)) continue;
    const clave = norm(url);
    const acc = porUrl.get(clave) ?? { impresiones: 0, clics: 0, ponderada: 0, consultas: 0, top: '', topImp: -1 };
    acc.impresiones += f.impressions;
    acc.clics += f.clicks;
    acc.ponderada += f.position * f.impressions;
    acc.consultas += 1;
    if (f.impressions > acc.topImp) {
      acc.topImp = f.impressions;
      acc.top = consulta;
    }
    porUrl.set(clave, acc);
  }

  const salida: FilaPareto[] = [];
  for (const [clave, a] of porUrl) {
    if (a.impresiones < minimo) continue;
    const posicion = a.impresiones > 0 ? a.ponderada / a.impresiones : 0;
    const ctr = a.impresiones > 0 ? a.clics / a.impresiones : 0;
    const esperado = ctrEsperado(posicion);
    // El potencial se expresa por mes sobre la ventana medida: 28 días y 90 días
    // no se comparan si no se normalizan.
    const factor = 28 / Math.max(1, dias);
    salida.push({
      url: clave,
      impresiones: a.impresiones,
      clics: a.clics,
      ctr,
      posicion: Math.round(posicion * 10) / 10,
      consultaTop: a.top,
      consultas: a.consultas,
      potencial: Math.max(0, Math.round((a.impresiones * esperado - a.clics) * factor)),
      brecha: esperado > 0 ? Math.max(0, 1 - ctr / esperado) : 0,
    });
  }

  salida.sort((x, y) => y.potencial - x.potencial);
  return o.top ? salida.slice(0, o.top) : salida;
}

/** Suma de potencial de las N primeras: mide si el corte es donde importa. */
export function concentracion(pareto: FilaPareto[], n = 20): { topN: number; total: number; pct: number } {
  const total = pareto.reduce((s, f) => s + f.potencial, 0);
  const topN = pareto.slice(0, n).reduce((s, f) => s + f.potencial, 0);
  return { topN, total, pct: total > 0 ? topN / total : 0 };
}

/**
 * Estado de cada URL frente al plan de intervenciones: en frío (no se toca
 * todavía), auditada (el CTR sigue mal después del plazo) o libre.
 */
export function marcarEstados(
  pareto: FilaPareto[],
  intervenciones: Map<string, string>,
  o: { cooldownDias?: number; hoy?: Date } = {},
): FilaParetoConEstado[] {
  // Sin valor explícito se usa el mismo enfriamiento que el ciclo: tener aquí un
  // 45 propio hacía que el Pareto y el selector juzgaran distinto la misma URL.
  const cooldown = o.cooldownDias ?? ENFRIAMIENTO_DIAS;
  const hoy = o.hoy ?? new Date();
  // La clave de una intervención puede venir con barra final, con mayúsculas o
  // con parámetros de campaña: se normaliza aquí para que «en frío» se aplique
  // de verdad. Antes el mapa guardaba `.../slug/` y el Pareto preguntaba por
  // `.../slug`, así que una página recién intervenida seguía marcada «libre».
  const normalizadas = new Map<string, string>();
  for (const [clave, fecha] of intervenciones) {
    const k = clave.startsWith('q:') ? clave.toLowerCase() : norm(clave);
    const previo = normalizadas.get(k);
    if (!previo || fecha > previo) normalizadas.set(k, fecha);
  }
  return pareto.map((f) => {
    const ultimo = normalizadas.get(norm(f.url)) ?? normalizadas.get(f.url);
    if (!ultimo) return { ...f, estado: 'libre' as const };
    const dias = Math.floor((hoy.getTime() - new Date(ultimo).getTime()) / 86_400_000);
    if (dias < cooldown) {
      const libre = new Date(new Date(ultimo).getTime() + cooldown * 86_400_000);
      return {
        ...f,
        estado: 'en-frio' as const,
        esperaDias: cooldown - dias,
        libreEl: libre.toISOString().slice(0, 10),
      };
    }
    // Pasado el plazo: si sigue muy por debajo de lo esperado, toca auditar.
    return { ...f, estado: f.brecha >= 0.6 ? ('auditar' as const) : ('libre' as const) };
  });
}

/** Tabla markdown del top N, lista para pegar en el chat o en el informe. */
export function tablaMarkdown(pareto: FilaParetoConEstado[], top = 20): string {
  const filas = pareto.slice(0, top).map((f, i) => {
    const slug = f.url.replace(/^https?:\/\/[^/]+/, '').replace(/\/$/, '');
    const estado = f.estado === 'en-frio' ? `en frío (${f.esperaDias}d)` : f.estado;
    return `| ${i + 1} | \`${slug}\` | ${f.consultaTop} | ${Math.round(f.impresiones).toLocaleString('es-MX')} | ${(f.ctr * 100).toFixed(2)} % | ${f.posicion} | **${f.potencial}** | ${estado} |`;
  });
  return [
    '| # | URL | Consulta principal | Impresiones | CTR | Pos. | Potencial/mes | Estado |',
    '|---|---|---|---|---|---|---|---|',
    ...filas,
  ].join('\n');
}

/**
 * Huecos de contenido: consultas con demanda real en las que el blog no está
 * ni en el top 15. Si nadie de casa responde, el problema no es el snippet de
 * una URL existente: es que falta la pieza.
 *
 * Es un indicio, no una orden: sirve para que el aviso diga «aquí hay tema»
 * en vez de terminar en «no hay nada que hacer».
 */
export function huecosDeContenido(
  filas: Array<{ page?: string; query?: string; impressions: number; position: number }>,
  o: { minimoImpresiones?: number; desdePosicion?: number; top?: number } = {},
): Array<{ consulta: string; impresiones: number; mejorPosicion: number }> {
  const minimo = o.minimoImpresiones ?? 500;
  const desde = o.desdePosicion ?? 15;
  const porConsulta = new Map<string, { impresiones: number; mejor: number }>();
  for (const f of filas) {
    const q = (f.query ?? '').trim();
    if (q === '') continue;
    const acc = porConsulta.get(q) ?? { impresiones: 0, mejor: Number.POSITIVE_INFINITY };
    acc.impresiones += f.impressions;
    acc.mejor = Math.min(acc.mejor, f.position > 0 ? f.position : Number.POSITIVE_INFINITY);
    porConsulta.set(q, acc);
  }
  return [...porConsulta.entries()]
    .filter(([, a]) => a.impresiones >= minimo && a.mejor > desde)
    .map(([consulta, a]) => ({ consulta, impresiones: a.impresiones, mejorPosicion: Math.round(a.mejor * 10) / 10 }))
    .sort((x, y) => y.impresiones - x.impresiones)
    .slice(0, o.top ?? 5);
}
