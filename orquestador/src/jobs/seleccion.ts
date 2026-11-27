/**
 * Política de selección editorial.
 *
 * Regla: HERMES interviene solo URL útiles, con una oportunidad, un riesgo o una
 * necesidad comprobable. Un día sin intervención valiosa termina en NO_ACTION.
 *
 * La antigüedad no autoriza nada: no suma puntos y solo desempata entre
 * oportunidades de utilidad comparable.
 *
 * Determinista y sin modelo: se calcula con GSC por página y consulta,
 * inventario e intervenciones previas.
 */

import type { TipoContenido } from './tipoContenido.ts';
import { normalizarUrl } from '../core/urls.ts';

export type EstadoSeleccion =
  | 'CREATE_CANDIDATE'
  | 'TOOL_AUDIT_REQUIRED'
  | 'UPDATE_CANDIDATE'
  | 'AUDIT_REQUIRED'
  | 'MAINTAIN'
  | 'NO_ACTION'
  | 'NEEDS_DATA'
  | 'DEFERRED_BY_COOLDOWN'
  | 'DEFERRED_BY_BUDGET'
  | 'NEEDS_HUMAN_REVIEW';

export type Intencion = 'empresarial' | 'tecnico-contable' | 'laboral-personal' | 'normativa' | 'mixta' | 'ambigua';

/** Fila de Search Console a nivel página + consulta. */
export type ConsultaPagina = {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  prevClicks?: number;
  prevImpressions?: number;
  prevPosition?: number;
  branded?: boolean;
};

/** Excepción por exactitud: solo con fuente oficial y dato concreto. */
export type OverrideExactitud = {
  /**
   * Por qué se autoriza tocar una página que por métricas está sana.
   *
   * - `VERIFIED_ACCURACY_RISK`: una fuente oficial contradice un dato publicado.
   * - `SEASONAL_WINDOW`: el calendario abre una fecha (aguinaldo, declaración
   *   anual, salario mínimo) y la pieza muestra el ciclo anterior. No es un
   *   error, es una actualización obligatoria por temporada.
   */
  tipo: 'VERIFIED_ACCURACY_RISK' | 'SEASONAL_WINDOW';
  fuenteOficial: string;
  datoIncorrecto: string;
  cambioRequerido: string;
  confianza: 'alta' | 'media';
  aprobacionNecesaria: boolean;
};

export type PerfilUrl = {
  url: string;
  /** Tipo de contenido clasificado sin modelo. */
  tipo?: TipoContenido;
  /** Override por error normativo o factual confirmado. */
  override?: OverrideExactitud;
  market: string;
  programa: 'IE' | 'SAD';
  intencion: Intencion;
  consultas: ConsultaPagina[];
  /** Días que cubren las métricas del perfil (90 por defecto). */
  diasVentana?: number;
  leads?: number;
  sesionesInteraccion?: number;
  productoAlegra?: boolean;
  cluster?: boolean;
  obsolescencia?: string;
  canibalizacion?: 'NINGUNA' | 'PENDIENTE' | 'RESUELTA';
  medicionPendiente?: boolean;
  ultimaIntervencion?: string;
  modified?: string;
  /** Fecha de publicacion original, para no juzgar un articulo recien salido. */
  publicado?: string;
  aeo?: { preguntaSinCitar: boolean; citaCompetidor: boolean };
  otroPais?: boolean;
  /** Mayor volumen de Ahrefs entre sus consultas, si se conoce. */
  volumenMax?: number;
};

export type Hipotesis = {
  problema: string;
  consulta: string;
  cambioMinimo: string;
  porQue: string;
  noTocar: string[];
  kpi: string;
  revisionDias: number;
};

export type Puntuacion = {
  total: number;
  desglose: Record<string, number>;
  penalizaciones: Record<string, number>;
  senales: string[];
};

export type Decision = {
  estado: EstadoSeleccion;
  url?: string;
  puntuacion?: Puntuacion;
  hipotesis?: Hipotesis;
  motivo: string;
  esperaDias?: number;
};

export type ConfigSeleccion = {
  cooldownDias: number;
  /** Dias minimos desde la publicacion para que CTR y posicion digan algo. */
  diasMaduracion: number;
  umbralIntervencion: number;
  umbralAuditoria: number;
  umbralMantener: number;
  impresionesMinimas: number;
  /** Volumen mínimo de Ahrefs para admitir el caso sin tráfico en GSC (VE). */
  volumenMinimoAhrefs?: number;
  usarVolumenAhrefs?: boolean;
};

export const CONFIG_POR_DEFECTO: ConfigSeleccion = {
  // Eran 45 y 45, y con el enfriamiento sumado dejaban cada página fuera del
  // radar 90 días después de una sola edición: el mercado se quedaba sin cola.
  // Una intervención necesita tiempo para posicionar, pero 21 días ya permiten
  // ver señal, y 15 de enfriamiento evitan el ruido sin vaciar la lista.
  //   EDITORIAL_MADURACION_DIAS / EDITORIAL_COOLDOWN_DIAS para moverlos.
  cooldownDias: Math.max(1, Number(process.env.EDITORIAL_COOLDOWN_DIAS ?? 15)),
  diasMaduracion: Math.max(7, Number(process.env.EDITORIAL_MADURACION_DIAS ?? 21)),
  // Calibrados sobre lo que la escala puede alcanzar hoy sin señales de negocio
  // ni AEO (máximo realista 65). Un umbral por encima del máximo no filtra:
  // paraliza.
  umbralIntervencion: 60,
  umbralAuditoria: 45,
  umbralMantener: 30,
  impresionesMinimas: 500,
  volumenMinimoAhrefs: 500,
  usarVolumenAhrefs: false,
};

/**
 * ¿Por qué NO se puede usar este candidato como alternativa? null = sí se puede.
 *
 * Al bajar a la siguiente consulta hay que saltarse lo que ya se hizo y lo que
 * está en enfriamiento. Sin esta guarda, la corrida bajaba a una consulta ya
 * intervenida y se detenía en «ya existe y está hecho»: cero acción diaria.
 */
export function motivoParaSaltar(
  e: { yaHecha: boolean; esperaDias: number | null; repetir: boolean },
): string | null {
  if (e.repetir) return null;
  if (e.yaHecha) return 'ya está hecho';
  if (e.esperaDias !== null) return `en enfriamiento (${e.esperaDias} días)`;
  return null;
}

/**
 * El atajo por clics potenciales solo corrige un «no» blando del selector.
 * `DEFERRED_BY_COOLDOWN`, `AUDIT_REQUIRED`, `NEEDS_DATA` y `NEEDS_HUMAN_REVIEW`
 * son respuestas, no ruido: pisarlas convertía un enfriamiento en reintervención.
 */
export function pisablePorPotencial(estado: EstadoSeleccion): boolean {
  return estado === 'NO_ACTION' || estado === 'MAINTAIN';
}

/**
 * CTR y posición de la PÁGINA: suma de sus consultas. Es lo que decide si una
 * intervención anterior sirvió, no el promedio de una consulta suelta.
 */
export function ctrDePagina(p: PerfilUrl): { impresiones: number; clics: number; ctr: number; posicion: number } {
  let impresiones = 0;
  let clics = 0;
  let ponderada = 0;
  for (const c of p.consultas) {
    impresiones += c.impressions;
    clics += c.clicks;
    ponderada += c.position * c.impressions;
  }
  return {
    impresiones,
    clics,
    ctr: impresiones > 0 ? clics / impresiones : 0,
    posicion: impresiones > 0 ? ponderada / impresiones : 0,
  };
}

/** CTR esperado por posición: contexto, nunca un 1,04 % aislado. */
export function ctrEsperado(posicion: number): number {
  if (posicion <= 1) return 0.28;
  if (posicion <= 2) return 0.15;
  if (posicion <= 3) return 0.11;
  if (posicion <= 5) return 0.07;
  if (posicion <= 10) return 0.035;
  if (posicion <= 15) return 0.015;
  return 0.005;
}

/** Un override solo vale con fuente oficial y dato concreto. */
export function overrideValido(perfil: PerfilUrl): boolean {
  const o = perfil.override;
  return Boolean(
    o &&
      (o.tipo === 'VERIFIED_ACCURACY_RISK' || o.tipo === 'SEASONAL_WINDOW') &&
      o.fuenteOficial.trim().length > 0 &&
      o.datoIncorrecto.trim().length > 0,
  );
}

const diasDesde = (iso: string, hoy: Date): number =>
  Math.floor((hoy.getTime() - new Date(iso).getTime()) / 86_400_000);

const suma = (c: ConsultaPagina[]): { clicks: number; impressions: number } => ({
  clicks: c.reduce((a, x) => a + x.clicks, 0),
  impressions: c.reduce((a, x) => a + x.impressions, 0),
});

/** Consulta objetivo: relevancia y oportunidad, no solo volumen bruto. */
export function consultaObjetivo(consultas: ConsultaPagina[]): ConsultaPagina | null {
  const util = consultas.filter((c) => c.impressions >= 50);
  if (util.length === 0) return null;
  const ganancia = (c: ConsultaPagina): number => Math.max(0, ctrEsperado(c.position) - c.ctr) * c.impressions;
  return [...util].sort((a, b) => ganancia(b) - ganancia(a))[0] ?? null;
}

/** Quick win: posición 4-15, demanda real y CTR por debajo de lo esperado. */
export function esQuickWin(c: ConsultaPagina, impresionesMinimas: number): boolean {
  return c.position >= 4 && c.position <= 15 && c.impressions >= impresionesMinimas && c.ctr < ctrEsperado(c.position) * 0.7;
}

/**
 * ¿Hay evidencia suficiente para intervenir? En mercados pequeños (VE) el
 * tráfico de GSC no llega al mínimo, así que se admite el volumen de Ahrefs.
 */
export function evidenciaSuficiente(perfil: PerfilUrl, cfg: ConfigSeleccion): boolean {
  if (perfil.consultas.some((c) => c.impressions >= cfg.impresionesMinimas)) return true;
  if (!cfg.usarVolumenAhrefs) return false;
  return (perfil.volumenMax ?? 0) >= (cfg.volumenMinimoAhrefs ?? 500);
}

/** Caída material contra el periodo anterior. */
export function esCaida(c: ConsultaPagina[]): { clics: number; impresiones: number; posiciones: number } | null {
  const hoy = suma(c);
  const antes = c.reduce(
    (a, x) => ({
      clicks: a.clicks + (x.prevClicks ?? x.clicks),
      impressions: a.impressions + (x.prevImpressions ?? x.impressions),
    }),
    { clicks: 0, impressions: 0 },
  );
  if (antes.clicks < 20 || antes.impressions < 500) return null;
  const dClics = (hoy.clicks - antes.clicks) / antes.clicks;
  const dImp = (hoy.impressions - antes.impressions) / antes.impressions;
  const conPrev = c.filter((x) => typeof x.prevPosition === 'number');
  const dPos = conPrev.length ? conPrev.reduce((a, x) => a + ((x.prevPosition as number) - x.position), 0) / conPrev.length : 0;
  if (dClics <= -0.3 || dImp <= -0.3 || dPos <= -5) return { clics: dClics, impresiones: dImp, posiciones: dPos };
  return null;
}

/** Puntuación de utilidad 0-100. La antigüedad no suma puntos. */
export function puntuar(perfil: PerfilUrl, cfg: ConfigSeleccion = CONFIG_POR_DEFECTO): Puntuacion {
  const desglose: Record<string, number> = {};
  const penalizaciones: Record<string, number> = {};
  const senales: string[] = [];

  const objetivo = consultaObjetivo(perfil.consultas);
  const total = suma(perfil.consultas);
  const caida = esCaida(perfil.consultas);

  let impacto = 0;
  if (caida) {
    impacto = 20;
    senales.push('caída material');
  } else if (objetivo && esQuickWin(objetivo, cfg.impresionesMinimas)) {
    impacto = 20;
    senales.push('quick win');
  } else if (objetivo && objetivo.position <= 15 && objetivo.impressions >= cfg.impresionesMinimas) {
    impacto = 8;
    senales.push('posición mejorable');
  }
  desglose['impacto_seo'] = impacto;

  desglose['icp'] =
    perfil.intencion === 'empresarial' ? 20 : perfil.intencion === 'normativa' ? 12 : perfil.intencion === 'mixta' ? 10 : 0;
  desglose['negocio'] = (perfil.leads ?? 0) > 0 ? 15 : (perfil.sesionesInteraccion ?? 0) > 0 ? 8 : 0;
  desglose['demanda'] = total.impressions >= 20_000 ? 15 : total.impressions >= 5_000 ? 10 : total.impressions >= 500 ? 5 : 0;
  const urgencia = perfil.obsolescencia || overrideValido(perfil) ? 10 : 0;
  desglose['urgencia'] = urgencia;
  if (perfil.obsolescencia) senales.push('obsolescencia verificable');
  if (overrideValido(perfil)) senales.push('error de exactitud con fuente oficial');
  desglose['producto'] = perfil.productoAlegra ? 10 : 0;
  desglose['aeo'] = perfil.aeo && (perfil.aeo.preguntaSinCitar || perfil.aeo.citaCompetidor) ? 5 : 0;
  desglose['cluster'] = perfil.cluster ? 5 : 0;

  if (perfil.intencion === 'tecnico-contable' || perfil.intencion === 'laboral-personal') {
    penalizaciones['intencion_no_empresario'] = -25;
  }
  if (perfil.canibalizacion === 'PENDIENTE') penalizaciones['canibalizacion_pendiente'] = -20;
  if (perfil.otroPais) penalizaciones['consulta_otro_pais'] = -30;
  if (!perfil.productoAlegra) penalizaciones['sin_conexion_negocio'] = -10;
  if (perfil.consultas.length === 0) penalizaciones['sin_evidencia'] = -15;

  const bruto = Object.values(desglose).reduce((a, b) => a + b, 0);
  const penal = Object.values(penalizaciones).reduce((a, b) => a + b, 0);
  return { total: Math.max(0, Math.min(100, bruto + penal)), desglose, penalizaciones, senales };
}

/** Hipótesis obligatoria. Sin ella no se redacta: se devuelve null. */
export function construirHipotesis(perfil: PerfilUrl, cfg: ConfigSeleccion = CONFIG_POR_DEFECTO): Hipotesis | null {
  const objetivo = consultaObjetivo(perfil.consultas);

  // Única excepción que puede ir por debajo del umbral: error de exactitud con
  // fuente oficial y dato concreto. Una caída de métricas no es un error factual.
  const o = perfil.override;
  if (o && overrideValido(perfil)) {
    const temporada = o.tipo === 'SEASONAL_WINDOW';
    return {
      problema: temporada ? `actualización por temporada: ${o.datoIncorrecto}` : `dato incorrecto o vencido: ${o.datoIncorrecto}`,
      consulta: objetivo?.query ?? '',
      cambioMinimo: o.cambioRequerido,
      porQue: temporada
        ? `la fecha se acerca (${o.fuenteOficial}) y la pieza tiene que mostrar el ciclo vigente antes de que se busque`
        : `la fuente oficial (${o.fuenteOficial}) contradice lo publicado y hay riesgo para el lector`,
      noTocar: ['URL', 'slug', 'resto del contenido'],
      kpi: temporada ? 'clics de la URL durante la ventana' : 'exactitud del dato y clics de la URL a 28 días',
      revisionDias: 15,
    };
  }

  // Si la página está cayendo, no se prescribe un cambio de title a ciegas:
  // hay que revisar página y SERP. Eso es auditoría, no redacción.
  if (esCaida(perfil.consultas)) return null;

  // Posición ganada con un CTR que no la refleja: el mejor caso posible de CTR
  // y el que el selector ignoraba. `esQuickWin` busca posiciones 4-15, así que
  // una página en el top 3 con 2 % de CTR no entraba en ninguna rama y terminaba
  // en «sin hipótesis verificable» (Venezuela: 9.295 clics/mes sobre la mesa).
  const paginaCtr = ctrDePagina(perfil);
  const esperadoPagina = ctrEsperado(paginaCtr.posicion);
  if (
    paginaCtr.impresiones >= cfg.impresionesMinimas &&
    paginaCtr.posicion > 0 &&
    paginaCtr.posicion <= 10 &&
    paginaCtr.ctr < esperadoPagina * 0.4
  ) {
    return {
      problema: `CTR de ${(paginaCtr.ctr * 100).toFixed(2)} % en posición ${paginaCtr.posicion.toFixed(1)} con ${paginaCtr.impresiones.toLocaleString('es-MX')} impresiones`,
      consulta: consultaObjetivo(perfil.consultas)?.query ?? objetivo?.query ?? '',
      cambioMinimo: 'reescribir el title y la meta descripción de esta URL',
      porQue: 'la posición ya está ganada: las impresiones no se convierten por la promesa del resultado, no por falta de contenido',
      noTocar: ['URL', 'slug', 'cuerpo del artículo'],
      kpi: `CTR de la URL a ${cfg.cooldownDias} días (objetivo ≥ ${(esperadoPagina * 100).toFixed(1)} %)`,
      revisionDias: cfg.cooldownDias,
    };
  }

  if (objetivo && esQuickWin(objetivo, cfg.impresionesMinimas)) {
    const esperado = ctrEsperado(objetivo.position);
    return {
      problema: `CTR ${(objetivo.ctr * 100).toFixed(2)} % en «${objetivo.query}» con ${objetivo.impressions.toLocaleString('es-MX')} impresiones y posición ${objetivo.position.toFixed(1)}`,
      consulta: objetivo.query,
      cambioMinimo: `reescribir el title y la meta descripción de esta URL para la consulta «${objetivo.query}»`,
      porQue: `la posición ${objetivo.position.toFixed(1)} ya está ganada: las impresiones no se convierten por la promesa del resultado, no por falta de contenido`,
      noTocar: ['URL', 'slug', 'cuerpo del artículo'],
      kpi: `CTR de la URL para «${objetivo.query}» a 45 días (objetivo ≥ ${(esperado * 100).toFixed(1)} %)`,
      revisionDias: 45,
    };
  }

  // Mercados con poco tráfico: el volumen de Ahrefs es la evidencia disponible.
  if (cfg.usarVolumenAhrefs && (perfil.volumenMax ?? 0) >= (cfg.volumenMinimoAhrefs ?? 500) && objetivo) {
    return {
      problema: `«${objetivo.query}» tiene ${(perfil.volumenMax ?? 0).toLocaleString('es-MX')} búsquedas/mes y la URL está en posición ${objetivo.position.toFixed(1)} con CTR ${(objetivo.ctr * 100).toFixed(2)} %`,
      consulta: objetivo.query,
      cambioMinimo: `reescribir el title y la meta descripción para «${objetivo.query}» y reforzar esa consulta en el primer párrafo`,
      porQue: `hay demanda comprobada en el mercado y la página no la está captando`,
      noTocar: ['URL', 'slug', 'resto del cuerpo'],
      kpi: `clics de la URL para «${objetivo.query}» a 45 días`,
      revisionDias: 45,
    };
  }

  // Una caída de clics o impresiones no dice por sí sola qué cambiar: hace falta
  // revisar la página y la SERP. Eso es AUDIT_REQUIRED, no redacción.
  return null;
}

/**
 * Clics recuperables AL MES: impresiones × CTR esperado para la posición menos
 * los clics que ya recibe, normalizado a 28 días. Las métricas del perfil
 * cubren la ventana de 90 días que manda la política; sin normalizar, la cifra
 * que se enseña en el aviso triplicaba el potencial real de cada mes.
 */
export function potencialDePagina(p: PerfilUrl): number {
  const m = ctrDePagina(p);
  const factor = 28 / Math.max(1, p.diasVentana ?? 90);
  return Math.max(0, Math.round((m.impresiones * ctrEsperado(m.posicion) - m.clics) * factor));
}

/** Mínimo de clics recuperables al mes para gastar tokens en una intervención. */
export const POTENCIAL_MINIMO = 100;

/**
 * La mejor intervención del mercado que el selector SÍ autoriza, ordenada por
 * clics recuperables. Es la red de seguridad del ciclo: cuando la consulta
 * ganadora del embudo resulta sana o sin datos, el mercado no puede quedarse
 * sin trabajar teniendo páginas con el snippet hundido.
 */
export function mejorIntervencionDelMercado(
  perfiles: PerfilUrl[],
  hoy: Date,
  cfg: ConfigSeleccion = CONFIG_POR_DEFECTO,
  intervenidas: Map<string, string> = new Map(),
  /** Si se pasa, solo se consideran estas URLs (p. ej. las que ya pasaron la etapa 1). */
  elegibles?: Set<string>,
): Decision | null {
  const elegiblesNorm = elegibles ? new Set([...elegibles].map(normalizarUrl)) : undefined;
  const candidatas = perfiles
    .filter((p) => !elegiblesNorm || elegiblesNorm.has(normalizarUrl(p.url)))
    .map((p) => ({ p, d: evaluarUrl(p, hoy, cfg, intervenidas) }))
    .filter((x) => x.d.estado === 'UPDATE_CANDIDATE' && x.d.hipotesis)
    .map((x) => ({ ...x, potencial: potencialDePagina(x.p) }))
    .filter((x) => x.potencial >= POTENCIAL_MINIMO)
    .sort((a, b) => b.potencial - a.potencial);
  return candidatas[0]?.d ?? null;
}

/** Evalúa una URL y devuelve su estado. */
export function evaluarUrl(
  perfil: PerfilUrl,
  hoy: Date,
  cfg: ConfigSeleccion = CONFIG_POR_DEFECTO,
  intervenidas: Map<string, string> = new Map(),
): Decision {
  if (perfil.programa !== 'IE') {
    return { estado: 'NO_ACTION', url: perfil.url, motivo: 'el programa no admite intervención editorial' };
  }

  // Un articulo sin senal no se juzga: ni recien publicado (Google todavia lo
  // esta indexando) ni recien optimizado (aun no hubo tiempo de ver el efecto).
  // Cuenta el cambio MAS RECIENTE de los tres: publicacion, edicion en WordPress
  // y ultima intervencion registrada por el agente. «certifica» tenia 4 dias y el
  // agente ya pedia cambiarle el titulo con CTR 0,00 %.
  const diasDe = (iso?: string): number | null => {
    if (!iso) return null;
    const d = Math.floor((hoy.getTime() - new Date(iso).getTime()) / 86_400_000);
    return Number.isFinite(d) ? d : null;
  };
  // La intervencion del agente la cubre el enfriamiento de abajo, con su propio
  // mensaje («se deja posicionar»). Aqui solo publicacion y edicion.
  const dPublicada = diasDe(perfil.publicado);
  const dEditada = diasDe(perfil.modified);
  const cambios = [dPublicada, dEditada].filter((d): d is number => d !== null && d >= 0);
  if (cambios.length > 0 && Math.min(...cambios) < cfg.diasMaduracion) {
    const edad = Math.min(...cambios);
    const cual = dEditada !== null && dEditada === edad ? 'editada' : 'publicada';
    return {
      estado: 'DEFERRED_BY_COOLDOWN',
      url: perfil.url,
      motivo:
        `${cual} hace ${edad} días y la ventana de maduración es de 0 a ${cfg.diasMaduracion}: ` +
        `todavía no hay señal, vuelve al ciclo en ${cfg.diasMaduracion - edad} días`,
      esperaDias: cfg.diasMaduracion - edad,
    };
  }

  // El ciclo de redacción solo procesa artículos. Las paginas de herramienta
  // (facturador gratuito y similares) cuentan como articulo: su titulo y su meta
  // deciden el CTR igual que en un post. Solo se excluyen calculadoras.
  const tipo = perfil.tipo ?? 'UNKNOWN';
  if (tipo === 'CALCULATOR') {
    return { estado: 'TOOL_AUDIT_REQUIRED', url: perfil.url, motivo: `${tipo.toLowerCase()}: fuera del ciclo de artículos, se audita aparte` };
  }
  if (tipo === 'CATEGORY_ARCHIVE' || tipo === 'HOME' || tipo === 'MEDIA') {
    return { estado: 'NO_ACTION', url: perfil.url, motivo: `${tipo.toLowerCase()}: no es contenido editorial` };
  }
  if (tipo === 'LANDING_PAGE' || tipo === 'UNKNOWN') {
    return { estado: 'NEEDS_HUMAN_REVIEW', url: perfil.url, motivo: `${tipo.toLowerCase()}: requiere revisión antes de redactar` };
  }
  if (perfil.consultas.length === 0) {
    return { estado: 'NEEDS_DATA', url: perfil.url, motivo: 'sin datos de página y consulta en GSC' };
  }
  if (!evidenciaSuficiente(perfil, cfg)) {
    return {
      estado: 'NO_ACTION',
      url: perfil.url,
      motivo: `evidencia insuficiente: ni ${cfg.impresionesMinimas} impresiones en GSC${cfg.usarVolumenAhrefs ? ` ni ${cfg.volumenMinimoAhrefs ?? 500} búsquedas/mes en Ahrefs` : ''}`,
    };
  }

  // La clave del estado se busca normalizada: el job puede haberla guardado con
  // barra final o con mayúsculas. `get` directo dejaba pasar el enfriamiento.
  const ultimo = perfil.ultimaIntervencion ?? intervenidas.get(normalizarUrl(perfil.url)) ?? intervenidas.get(perfil.url);
  const diasDesdeUltima = ultimo ? diasDesde(ultimo, hoy) : null;
  if (diasDesdeUltima !== null && diasDesdeUltima < cfg.cooldownDias) {
    return {
      estado: 'DEFERRED_BY_COOLDOWN',
      url: perfil.url,
      esperaDias: cfg.cooldownDias - diasDesdeUltima,
      motivo:
        `intervenida hace ${diasDesdeUltima} días y la ventana de maduración es de 0 a ${cfg.cooldownDias}: ` +
        `se deja posicionar, vuelve al ciclo en ${cfg.cooldownDias - diasDesdeUltima} días`,
    };
  }

  // Ya pasó el plazo y la página sigue sin recibir clics para su posición.
  // Reintervenir sería apostar a la misma hipótesis que no funcionó: el caso es
  // de auditoría (página, SERP y snippet) antes de volver a escribir.
  if (diasDesdeUltima !== null) {
    const pagina = ctrDePagina(perfil);
    if (pagina.impresiones >= cfg.impresionesMinimas && pagina.ctr < ctrEsperado(pagina.posicion) * 0.4) {
      return {
        estado: 'AUDIT_REQUIRED',
        url: perfil.url,
        motivo:
          `intervenida hace ${diasDesdeUltima} días y el CTR sigue en ${(pagina.ctr * 100).toFixed(2)} % ` +
          `para posición ${pagina.posicion.toFixed(1)} (esperado ≈ ${(ctrEsperado(pagina.posicion) * 100).toFixed(1)} %): ` +
          'auditar página, SERP y snippet antes de volver a tocar',
      };
    }
  }
  if (perfil.medicionPendiente) {
    return {
      estado: 'DEFERRED_BY_COOLDOWN',
      url: perfil.url,
      motivo: 'intervención pendiente de medición: no se repite',
    };
  }
  if (perfil.canibalizacion === 'PENDIENTE') {
    return {
      estado: 'AUDIT_REQUIRED',
      url: perfil.url,
      motivo: 'canibalización sin resolver: no se interviene hasta aclararla',
    };
  }

  if (perfil.intencion === 'ambigua') {
    // «Ambigua» quiere decir «no reconozco el tema», no «no hay nada que hacer».
    // Si la página ya está en el top 10 y su CTR está muy por debajo de lo que esa
    // posición debería dar, el problema es el resultado en Google: eso se arregla
    // con título y meta, sin tocar el contenido ni adivinar la intención.
    // (Venezuela, 6-nov: `unidad tributaria 2026` en posición 1,6 con CTR 2,7 %
    // quedaba en «no se decide sin revisión» y el mercado entero no trabajaba.)
    const paginaAmb = ctrDePagina(perfil);
    const esperadoAmb = ctrEsperado(paginaAmb.posicion);
    const ctrMalo = paginaAmb.impresiones >= cfg.impresionesMinimas && paginaAmb.posicion > 0 && paginaAmb.posicion <= 10 && paginaAmb.ctr < esperadoAmb * 0.4;
    if (!ctrMalo) {
      return {
        estado: 'NEEDS_HUMAN_REVIEW',
        url: perfil.url,
        motivo: 'intención ambigua y sin problema de CTR medible: no se decide sin revisión',
      };
    }
    const consultaAmb = consultaObjetivo(perfil.consultas);
    return {
      estado: 'UPDATE_CANDIDATE',
      url: perfil.url,
      motivo: `posición ${paginaAmb.posicion.toFixed(1)} con CTR ${(paginaAmb.ctr * 100).toFixed(2)} % (esperado ≈ ${(esperadoAmb * 100).toFixed(1)} %): el problema es el resultado en Google, no el contenido`,
      hipotesis: {
        problema: `CTR de ${(paginaAmb.ctr * 100).toFixed(2)} % en posición ${paginaAmb.posicion.toFixed(1)} con ${paginaAmb.impresiones.toLocaleString('es-MX')} impresiones`,
        consulta: consultaAmb?.query ?? '',
        cambioMinimo: 'title y meta descripción de esta URL',
        porQue: 'la página ya está en el top 10 y las impresiones no se convierten por la promesa del resultado',
        noTocar: ['URL', 'slug', 'cuerpo del artículo'],
        kpi: `CTR de la URL a 45 días (objetivo ≥ ${(esperadoAmb * 100).toFixed(1)} %)`,
        revisionDias: 45,
      },
    };
  }

  const puntuacion = puntuar(perfil, cfg);
  const hipotesis = construirHipotesis(perfil, cfg);

  // Las señales materiales mandan sobre el número: un dato vencido o una caída
  // son problemas ciertos; una brecha de CTR exige auditoría antes de tocar.
  const caida = esCaida(perfil.consultas);
  const objetivo = consultaObjetivo(perfil.consultas);
  const quick = objetivo ? esQuickWin(objetivo, cfg.impresionesMinimas) : false;

  // El índice de utilidad pesa criterios que casi siempre dan cero (negocio,
  // urgencia, AEO): una página en el top 3 con 2,7 % de CTR y ~9.000 clics al
  // mes sobre la mesa quedaba fuera por nota. Si el potencial medible supera el
  // umbral, la evidencia manda sobre la nota.
  const paginaPot = ctrDePagina(perfil);
  const potPagina = potencialDePagina(perfil);
  // El público manda: una URL para contadores no se toca desde Inteligencia
  // Empresarial, por mucho potencial que deje (es contenido del blog para
  // contadores, otro programa editorial).
  const publicoDeIE = perfil.intencion !== 'tecnico-contable';
  if (hipotesis && publicoDeIE && potPagina >= POTENCIAL_MINIMO) {
    return {
      estado: 'UPDATE_CANDIDATE',
      url: perfil.url,
      puntuacion,
      hipotesis,
      motivo: `potencial ≈ ${potPagina} clics/mes recuperables (CTR ${(paginaPot.ctr * 100).toFixed(2)} % en posición ${paginaPot.posicion.toFixed(1)}; utilidad ${puntuacion.total}/100)`,
    };
  }

  const conOverride = Boolean(hipotesis && overrideValido(perfil));
  void caida;
  void quick;

  if (puntuacion.total < cfg.umbralMantener) {
    return {
      estado: 'NO_ACTION',
      url: perfil.url,
      puntuacion,
      motivo: `utilidad ${puntuacion.total}/100 por debajo del mínimo (${cfg.umbralMantener})`,
    };
  }
  if (!hipotesis) {
    // Una caída material abre el caso, no lo autoriza: hay que mirar página y
    // SERP antes de decidir qué cambiar.
    if (caida && puntuacion.total >= cfg.umbralMantener) {
      return {
        estado: 'AUDIT_REQUIRED',
        url: perfil.url,
        puntuacion,
        motivo: 'caída material: hace falta revisar la página y la SERP antes de intervenir',
      };
    }
    return {
      estado: puntuacion.total >= cfg.umbralAuditoria ? 'AUDIT_REQUIRED' : 'MAINTAIN',
      url: perfil.url,
      puntuacion,
      motivo: 'sin hipótesis verificable: no se redacta por redactar',
    };
  }
  if (puntuacion.total >= cfg.umbralIntervencion || (conOverride && puntuacion.total >= cfg.umbralMantener)) {
    return {
      estado: 'UPDATE_CANDIDATE',
      url: perfil.url,
      puntuacion,
      hipotesis,
      motivo: `utilidad ${puntuacion.total}/100`,
    };
  }
  if (puntuacion.total >= cfg.umbralAuditoria) {
    return {
      estado: 'AUDIT_REQUIRED',
      url: perfil.url,
      puntuacion,
      hipotesis,
      motivo: `utilidad ${puntuacion.total}/100: auditoría antes de tocar`,
    };
  }
  return {
    estado: 'MAINTAIN',
    url: perfil.url,
    puntuacion,
    hipotesis,
    motivo: `utilidad ${puntuacion.total}/100: se mantiene`,
  };
}

/** Orden de trabajo: lo urgente primero. La antigüedad solo desempata. */
export function ordenarDecisiones(decisiones: Decision[], perfiles: Map<string, PerfilUrl>): Decision[] {
  const peso = (d: Decision): number => {
    if (d.estado !== 'UPDATE_CANDIDATE') {
      if (d.estado === 'AUDIT_REQUIRED') {
        const p = d.url ? perfiles.get(d.url) : undefined;
        // Una caída material pesa más que una brecha de CTR dentro de auditoría.
        return p && esCaida(p.consultas) ? 5 : 6;
      }
      if (d.estado === 'CREATE_CANDIDATE') return 7;
      return 8;
    }
    const p = d.url ? perfiles.get(d.url) : undefined;
    if (p?.obsolescencia) return 1;
    if (p && esCaida(p.consultas)) return 2;
    if ((p?.leads ?? 0) > 0) return 3;
    if (p?.aeo) return 4;
    return 3;
  };

  return [...decisiones].sort((a, b) => {
    const pa = peso(a);
    const pb = peso(b);
    if (pa !== pb) return pa - pb;
    const sa = a.puntuacion?.total ?? 0;
    const sb = b.puntuacion?.total ?? 0;
    if (sa !== sb) return sb - sa;
    const fa = a.url ? new Date(perfiles.get(a.url)?.modified ?? 0).getTime() : 0;
    const fb = b.url ? new Date(perfiles.get(b.url)?.modified ?? 0).getTime() : 0;
    return fa - fb;
  });
}

/** Decisión del día: la mejor oportunidad, o NO_ACTION si no hay ninguna. */
export function elegirTrabajoDelDia(
  perfiles: PerfilUrl[],
  hoy: Date,
  cfg: ConfigSeleccion = CONFIG_POR_DEFECTO,
  intervenidas: Map<string, string> = new Map(),
): Decision {
  const mapa = new Map(perfiles.map((p) => [p.url, p]));
  const evaluadas = perfiles.map((p) => evaluarUrl(p, hoy, cfg, intervenidas));
  const ordenadas = ordenarDecisiones(evaluadas, mapa);

  const elegible = ordenadas.find((d) => d.estado === 'UPDATE_CANDIDATE');
  if (elegible) return elegible;

  const auditoria = ordenadas.find((d) => d.estado === 'AUDIT_REQUIRED');
  if (auditoria) return auditoria;

  const herramienta = ordenadas.find((d) => d.estado === 'TOOL_AUDIT_REQUIRED');
  if (herramienta) return herramienta;

  const sinDatos = ordenadas.find((d) => d.estado === 'NEEDS_DATA');
  if (sinDatos) return sinDatos;

  return {
    estado: 'NO_ACTION',
    motivo: `ninguna URL supera el umbral de utilidad (${cfg.umbralIntervencion}/100) con hipótesis verificable`,
  };
}

/**
 * Resuelve la canibalización en vez de solo bloquearla.
 *
 * Cuando dos páginas propias compiten por la misma consulta, la que más clics
 * se lleva es la principal y puede intervenirse; la otra queda marcada para
 * diferenciar, nunca para reescribirse a ciegas.
 */
export function resolverCanibalizacion(perfiles: PerfilUrl[]): PerfilUrl[] {
  const porConsulta = new Map<string, Array<{ url: string; clicks: number; position: number }>>();
  for (const p of perfiles) {
    for (const c of p.consultas) {
      if (c.position > 20 || c.clicks < 5) continue;
      porConsulta.set(c.query, [...(porConsulta.get(c.query) ?? []), { url: p.url, clicks: c.clicks, position: c.position }]);
    }
  }

  const principal = new Map<string, string>();
  for (const [, lista] of porConsulta) {
    const unicas = [...new Map(lista.map((x) => [x.url, x])).values()];
    if (unicas.length < 2) continue;
    const ganadora = [...unicas].sort((a, b) => b.clicks - a.clicks || a.position - b.position)[0];
    if (ganadora) principal.set(ganadora.url, ganadora.url);
  }

  return perfiles.map((p) => {
    if (!principal.has(p.url) && p.canibalizacion === 'PENDIENTE') return p;
    if (principal.has(p.url)) return { ...p, canibalizacion: 'NINGUNA' as const };
    return p;
  });
}

/**
 * Modo continuo: si el estricto no encuentra nada, se toma la mejor página
 * elegible con una hipótesis concreta. El trabajo no se detiene, pero cada
 * intervención sigue teniendo su razón y su KPI.
 */
export function elegirContinuo(
  perfiles: PerfilUrl[],
  hoy: Date,
  cfg: ConfigSeleccion = CONFIG_POR_DEFECTO,
  intervenidas: Map<string, string> = new Map(),
): Decision | null {
  const candidatas = perfiles
    .filter((p) => (p.tipo ?? 'UNKNOWN') === 'ARTICLE')
    .filter((p) => p.intencion !== 'tecnico-contable' && p.intencion !== 'laboral-personal')
    .filter((p) => p.consultas.length > 0)
    .filter((p) => p.canibalizacion !== 'PENDIENTE')
    .filter((p) => {
      const ultimo = p.ultimaIntervencion ?? intervenidas.get(normalizarUrl(p.url)) ?? intervenidas.get(p.url);
      if (!ultimo) return true;
      return diasDesde(ultimo, hoy) >= cfg.cooldownDias && !p.medicionPendiente;
    })
    .map((p) => ({ p, s: puntuar(p, cfg), h: construirHipotesis(p, cfg) }))
    .filter((x) => x.h !== null && x.s.total >= cfg.umbralMantener)
    .sort((a, b) => b.s.total - a.s.total);

  const mejor = candidatas[0];
  if (!mejor) return null;

  return {
    estado: 'UPDATE_CANDIDATE',
    url: mejor.p.url,
    puntuacion: mejor.s,
    hipotesis: mejor.h as Hipotesis,
    motivo: `modo continuo: mejor oportunidad disponible (${mejor.s.total}/100)`,
  };
}
