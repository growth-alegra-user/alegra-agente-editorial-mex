/**
 * Calendario editorial: las fechas que se repiten cada año.
 *
 * Search Console no puede avisar de lo que todavía no ha pasado: cuando el
 * aguinaldo empieza a buscarse, la ventana ya está encima. El radar de novedades
 * tampoco lo cubre, porque no es una norma nueva. Esto sí: una lista de eventos
 * con su fecha pico y una ventana de anticipación.
 *
 * Dos salidas, las mismas que ya entiende el selector:
 *  - la pieza existe → `override` de temporada, que autoriza intervenirla aunque
 *    su CTR sea sano (hay que actualizar montos, fechas y calendario);
 *  - no existe → propuesta de artículo nuevo, con la misma forma que una novedad.
 *
 * Determinista: no llama a ningún modelo y no inventa fechas. Si el evento no
 * trae fuente oficial, no se propone.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { normalizarUrl } from '../core/urls.ts';
import type { CreacionNovedad } from './novedades.ts';
import type { OverrideExactitud, PerfilUrl } from './seleccion.ts';

export type EventoTemporada = {
  id: string;
  /** Nombre para el aviso: «Aguinaldo», «Declaración anual». */
  nombre: string;
  /** Consulta con la que se busca en el blog y, si falta la pieza, con la que se crea. */
  consulta: string;
  /** Día del pico (el que más se busca). */
  pico: { mes: number; dia: number };
  /** Días de anticipación con los que se abre la ventana. */
  anticipacion: number;
  /** Días que la ventana sigue abierta después del pico. */
  cola?: number;
  /** Palabras que identifican la pieza en el blog (slug o consultas). */
  claves: string[];
  /** Portal oficial del evento. Sin esto no se propone nada. */
  fuente: string;
  fuenteNombre: string;
  /** Qué hay que actualizar cuando la ventana se abre. */
  cambio: string;
};

export type ConfigCalendario = { activo: boolean; eventos: EventoTemporada[] };

const VACIO: ConfigCalendario = { activo: false, eventos: [] };

export function cargarCalendario(configDir: string, marketId: string): ConfigCalendario {
  const ruta = join(configDir, `${marketId}.json`);
  if (!existsSync(ruta)) return VACIO;
  try {
    const crudo = JSON.parse(readFileSync(ruta, 'utf8')) as Partial<ConfigCalendario>;
    const eventos = (crudo.eventos ?? []).filter(
      (e): e is EventoTemporada =>
        Boolean(e?.id && e?.consulta && e?.pico?.mes && e?.pico?.dia && e?.fuente && Array.isArray(e?.claves)),
    );
    return { activo: crudo.activo !== false && eventos.length > 0, eventos };
  } catch {
    return VACIO;
  }
}

const medianoche = (d: Date): Date => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * El pico más cercano a `hoy`, en cualquier dirección.
 *
 * Se mira también el del año anterior: el día después del pico la ventana sigue
 * abierta por la cola, y devolver el del año siguiente la cerraba de golpe.
 */
export function picoMasCercano(e: EventoTemporada, hoy: Date): Date {
  const anio = hoy.getUTCFullYear();
  const hoyMs = medianoche(hoy).getTime();
  const candidatos = [anio - 1, anio, anio + 1].map((a) => new Date(Date.UTC(a, e.pico.mes - 1, e.pico.dia)));
  return candidatos.sort((a, b) => Math.abs(a.getTime() - hoyMs) - Math.abs(b.getTime() - hoyMs))[0]!;
}

export type VentanaEvento = {
  evento: EventoTemporada;
  /** Días que faltan para el pico (negativo si ya pasó). */
  diasParaPico: number;
  abierta: boolean;
};

/**
 * ¿La ventana está abierta hoy?
 *
 * Se abre `anticipacion` días antes del pico y se cierra `cola` días después
 * (0 por defecto: el día del pico es el último útil, porque un artículo de
 * aguinaldo publicado el 25 de diciembre no sirve).
 */
export function ventanaDe(e: EventoTemporada, hoy: Date): VentanaEvento {
  const pico = picoMasCercano(e, hoy);
  const diasParaPico = Math.round((pico.getTime() - medianoche(hoy).getTime()) / 86_400_000);
  const cola = Math.max(0, e.cola ?? 0);
  return { evento: e, diasParaPico, abierta: diasParaPico <= e.anticipacion && diasParaPico >= -cola };
}

export function eventosActivos(cfg: ConfigCalendario, hoy: Date): VentanaEvento[] {
  if (!cfg.activo) return [];
  return cfg.eventos
    .map((e) => ventanaDe(e, hoy))
    .filter((v) => v.abierta)
    // Primero lo que está más cerca de su pico.
    .sort((a, b) => a.diasParaPico - b.diasParaPico);
}

const palabras = (t: string): string[] =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);

/** ¿El SLUG de esta página nombra el evento? Es la señal fuerte. */
export function slugDelEvento(e: EventoTemporada, perfil: PerfilUrl): boolean {
  const claves = new Set(palabras([e.consulta, e.nombre, ...e.claves].join(' ')));
  const deSlug = palabras(normalizarUrl(perfil.url).replace(/^https?:\/\/[^/]+/, '').replace(/-/g, ' '));
  const frase = palabras(e.consulta);
  if (frase.length > 0 && frase.every((w) => deSlug.includes(w))) return true;
  return deSlug.filter((w) => claves.has(w)).length >= 2;
}

/** ¿Esta página es la del evento? Se mira el slug y las consultas que atiende. */
export function esPiezaDelEvento(e: EventoTemporada, perfil: PerfilUrl): boolean {
  if (slugDelEvento(e, perfil)) return true;
  const lista = palabras([e.consulta, e.nombre, ...e.claves].join(' '));
  if (lista.length === 0) return false;
  const claves = new Set(lista);
  // En las consultas basta la palabra núcleo del evento: una consulta es corta y
  // específica («aguinaldo 2026»), no una frase larga como un slug.
  const enConsultas = [...claves].filter((w) => palabras(perfil.consultas.map((c) => c.query).join(' ')).includes(w));
  const nucleo = palabras(e.claves[0] ?? e.consulta)[0] ?? '';
  if (nucleo && enConsultas.includes(nucleo)) return true;
  return enConsultas.length >= 2;
}

/**
 * Override de temporada: autoriza intervenir una URL que por métricas está sana.
 *
 * El «dato incorrecto» es la ventana: la pieza enseña el ciclo anterior y el
 * lector llega buscando el vigente. La fecha del pico va en el texto para que el
 * redactor sepa qué actualizar sin adivinarlo.
 */
export function comoOverride(e: EventoTemporada, url: string, diasParaPico: number): OverrideExactitud {
  return {
    tipo: 'SEASONAL_WINDOW',
    fuenteOficial: e.fuente,
    datoIncorrecto: `${e.nombre}: la ventana se cierra en ${diasParaPico} día(s) (${e.pico.dia}/${e.pico.mes}) y la pieza muestra el ciclo anterior`,
    cambioRequerido: e.cambio,
    confianza: 'alta',
    aprobacionNecesaria: false,
  };
}

/** Propuesta de artículo nuevo cuando no hay ninguna pieza que cubra el evento. */
export function comoCreacion(e: EventoTemporada, diasParaPico: number, hoy: Date): CreacionNovedad {
  return {
    consulta: e.consulta,
    titulo: e.nombre,
    motivo: `temporada: «${e.nombre}» llega en ${diasParaPico} día(s) y ninguna pieza del blog la cubre`,
    fuente: e.fuente,
    fuenteNombre: e.fuenteNombre,
    fechaNovedad: null,
    confirmadoEn: hoy.toISOString(),
  };
}

export type ResultadoCalendario = {
  aplicados: Array<{ evento: string; url: string; diasParaPico: number }>;
  creaciones: CreacionNovedad[];
  avisos: string[];
};

/**
 * Cruza los eventos abiertos con las páginas del mercado.
 *
 * No devuelve la URL si la pieza está en enfriamiento: reescribirla otra vez
 * mediría ruido. En ese caso lo dice en `avisos`, porque el operador necesita
 * saber que la temporada se está quedando sin acción.
 *
 * `inventario` es la red de seguridad contra duplicados: una pieza del tema puede
 * existir sin aparecer en los perfiles (sin filas de Search Console en la
 * ventana). Proponer un artículo nuevo ahí abriría una URL que compite con la
 * que ya está publicada, y además detendría la corrida entera en la comprobación
 * de «dueño existente».
 */
export function aplicarCalendario(
  cfg: ConfigCalendario,
  perfiles: PerfilUrl[],
  hoy: Date,
  o: {
    enfriamiento?: (url: string) => number | null;
    inventario?: Array<{ url: string; title?: string }>;
  } = {},
): ResultadoCalendario {
  const aplicados: ResultadoCalendario['aplicados'] = [];
  const creaciones: CreacionNovedad[] = [];
  const avisos: string[] = [];

  const porImpresiones = (a: PerfilUrl, b: PerfilUrl): number =>
    b.consultas.reduce((x, c) => x + c.impressions, 0) - a.consultas.reduce((x, c) => x + c.impressions, 0);

  for (const v of eventosActivos(cfg, hoy)) {
    // Dos pasadas: primero las piezas cuyo SLUG nombra el evento, después las que
    // solo lo tocan en alguna consulta. Sin este orden, la página de ISR que
    // responde a «calculadora de aguinaldo» ganaba por impresiones y dejaba fuera
    // a la pieza real de aguinaldo (MX, 19-nov: se marcó como pieza del evento
    // «como-se-calcula-el-isr»).
    const delTema = perfiles.filter((p) => p.programa === 'IE' && esPiezaDelEvento(v.evento, p));
    const porSlug = delTema.filter((p) => slugDelEvento(v.evento, p));
    const candidatas = (porSlug.length > 0 ? porSlug : delTema).sort(porImpresiones);
    const elegida = candidatas[0];
    if (!elegida) {
      const enInventario = (o.inventario ?? []).find((p) =>
        esPiezaDelEvento(v.evento, {
          url: p.url,
          market: '',
          programa: 'IE',
          intencion: 'empresarial',
          consultas: [],
        }),
      );
      if (enInventario) {
        avisos.push(
          `temporada: «${v.evento.nombre}» a ${v.diasParaPico} días — la pieza existe (${enInventario.url.replace('https://blog.alegra.com', '')}) pero no tiene datos en la ventana: no se propone crear otra`,
        );
        continue;
      }
      creaciones.push(comoCreacion(v.evento, v.diasParaPico, hoy));
      avisos.push(`temporada: «${v.evento.nombre}» a ${v.diasParaPico} días — sin pieza que la cubra: se propone artículo nuevo`);
      continue;
    }
    const espera = o.enfriamiento?.(elegida.url) ?? null;
    if (espera !== null && espera > 0) {
      avisos.push(
        `temporada: «${v.evento.nombre}» a ${v.diasParaPico} días — ${elegida.url} está en enfriamiento (${espera} días)`,
      );
      continue;
    }
    elegida.override = comoOverride(v.evento, elegida.url, v.diasParaPico);
    aplicados.push({ evento: v.evento.nombre, url: elegida.url, diasParaPico: v.diasParaPico });
    avisos.push(`temporada: «${v.evento.nombre}» a ${v.diasParaPico} días — se interviene ${elegida.url}`);
  }
  return { aplicados, creaciones, avisos };
}
