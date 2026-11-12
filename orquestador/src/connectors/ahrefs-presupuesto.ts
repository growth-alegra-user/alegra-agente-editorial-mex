/**
 * Presupuesto de Ahrefs.
 *
 * La API REST v3 no devuelve `apiUsageCosts` (el MCP sí), así que el ciclo no
 * puede leer lo que gastó: durante meses la caché guardó `units=0` y nadie sabía
 * cuántas unidades se quemaban. Aquí se estima con el coste medido (una fila de
 * keywords-explorer ≈ 42 unidades) y se acumula día y mes con un tope duro.
 *
 * El tope no es un adorno: si un día se pide un SERP por cada candidata con el
 * inventario vacío, la corrida se dispara sin que nadie la mire. Al pasarse, la
 * llamada no se hace y el ciclo sigue sin ese dato (nunca se inventa).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Coste medido: 4 filas ≈ 88 unidades; 6 filas ≈ 252. Se redondea a 42 por fila. */
export const UNIDADES_POR_FILA = 42;
/** Suelo por llamada: una petición de una sola fila también cuesta. */
export const UNIDADES_MINIMAS = 42;

export type ConsumoDia = { llamadas: number; filas: number; unidades: number };
export type EstadoAhrefs = {
  mes: string;
  unidadesMes: number;
  porDia: Record<string, ConsumoDia>;
  /** Últimos cortes por tope, para que el aviso pueda decirlo. */
  cortes: Array<{ fecha: string; motivo: string }>;
};

const VACIO = (mes: string): EstadoAhrefs => ({ mes, unidadesMes: 0, porDia: {}, cortes: [] });

const dia = (d: Date): string => d.toISOString().slice(0, 10);
const mes = (d: Date): string => d.toISOString().slice(0, 7);

export function estimarUnidades(filas: number): number {
  if (filas <= 0) return 0;
  return Math.max(UNIDADES_MINIMAS, filas * UNIDADES_POR_FILA);
}

export function leerEstado(ruta: string, ahora: Date): EstadoAhrefs {
  try {
    const j = JSON.parse(readFileSync(ruta, 'utf8')) as Partial<EstadoAhrefs>;
    const estado: EstadoAhrefs = {
      mes: j.mes ?? mes(ahora),
      unidadesMes: j.unidadesMes ?? 0,
      porDia: j.porDia ?? {},
      cortes: (j.cortes ?? []).slice(-10),
    };
    // Cambio de mes: los totales diarios se reinician, el histórico no se arrastra.
    if (estado.mes !== mes(ahora)) {
      estado.mes = mes(ahora);
      estado.unidadesMes = 0;
      estado.porDia = {};
    }
    return estado;
  } catch {
    return VACIO(mes(ahora));
  }
}

export function guardarEstado(ruta: string, estado: EstadoAhrefs): void {
  try {
    mkdirSync(dirname(ruta), { recursive: true });
    writeFileSync(ruta, JSON.stringify(estado, null, 2), 'utf8');
  } catch {
    /* el contador nunca tumba una corrida */
  }
}

export type Tope = { dia: number; mes: number };

export const topeDesdeEntorno = (): Tope => ({
  dia: Number(process.env.AHREFS_TOPE_DIA ?? 3_000),
  mes: Number(process.env.AHREFS_TOPE_MES ?? 40_000),
});

export type Permiso = { permitido: boolean; motivo: string; unidades: number; hoy: number; mes: number };

/**
 * ¿Cabe esta llamada? Se pregunta ANTES de pedirla, con las filas estimadas.
 * Un tope en 0 (o `AHREFS_PRESUPUESTO=0`) desactiva el control: se registra pero
 * no corta, útil para una corrida puntual a mano.
 */
export function puedeGastar(
  estado: EstadoAhrefs,
  filas: number,
  ahora: Date,
  tope: Tope = topeDesdeEntorno(),
): Permiso {
  const unidades = estimarUnidades(filas);
  const consumo = estado.porDia[dia(ahora)] ?? { llamadas: 0, filas: 0, unidades: 0 };
  const hoy = consumo.unidades;
  const delMes = estado.unidadesMes;
  if (process.env.AHREFS_PRESUPUESTO === '0') {
    return { permitido: true, motivo: 'control desactivado (AHREFS_PRESUPUESTO=0)', unidades, hoy, mes: delMes };
  }
  if (tope.dia > 0 && hoy + unidades > tope.dia) {
    return { permitido: false, motivo: `tope diario: ${hoy}+${unidades} > ${tope.dia} unidades`, unidades, hoy, mes: delMes };
  }
  if (tope.mes > 0 && delMes + unidades > tope.mes) {
    return { permitido: false, motivo: `tope mensual: ${delMes}+${unidades} > ${tope.mes} unidades`, unidades, hoy, mes: delMes };
  }
  return { permitido: true, motivo: 'dentro del tope', unidades, hoy, mes: delMes };
}

export function registrar(
  estado: EstadoAhrefs,
  filas: number,
  ahora: Date,
  llamada = 'ahrefs',
): EstadoAhrefs {
  const unidades = estimarUnidades(filas);
  const clave = dia(ahora);
  const previo = estado.porDia[clave] ?? { llamadas: 0, filas: 0, unidades: 0 };
  return {
    ...estado,
    unidadesMes: estado.unidadesMes + unidades,
    porDia: {
      ...estado.porDia,
      [clave]: {
        llamadas: previo.llamadas + 1,
        filas: previo.filas + filas,
        unidades: previo.unidades + unidades,
      },
    },
    cortes: estado.cortes,
  };
}

export function cortar(estado: EstadoAhrefs, motivo: string, ahora: Date): EstadoAhrefs {
  return { ...estado, cortes: [...estado.cortes, { fecha: ahora.toISOString(), motivo }].slice(-10) };
}

/** Línea para el log y para el aviso: `Ahrefs: 2 llamadas · 16 filas · ≈672 unidades (hoy 672/6,000)`. */
export function resumenConsumo(estado: EstadoAhrefs, ahora: Date, tope: Tope = topeDesdeEntorno()): string {
  const consumo = estado.porDia[dia(ahora)] ?? { llamadas: 0, filas: 0, unidades: 0 };
  const hoy = tope.dia > 0 ? `${consumo.unidades.toLocaleString('es-MX')}/${tope.dia.toLocaleString('es-MX')}` : `${consumo.unidades.toLocaleString('es-MX')}`;
  return `Ahrefs: ${consumo.llamadas} llamada(s) · ${consumo.filas} fila(s) · ≈${consumo.unidades.toLocaleString('es-MX')} unidades (hoy ${hoy} · mes ${estado.unidadesMes.toLocaleString('es-MX')})`;
}
