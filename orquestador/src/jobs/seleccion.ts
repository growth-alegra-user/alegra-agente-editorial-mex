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

export type EstadoSeleccion =
  | 'CREATE_CANDIDATE'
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

export type PerfilUrl = {
  url: string;
  market: string;
  programa: 'IE' | 'SAD';
  intencion: Intencion;
  consultas: ConsultaPagina[];
  leads?: number;
  sesionesInteraccion?: number;
  productoAlegra?: boolean;
  cluster?: boolean;
  obsolescencia?: string;
  canibalizacion?: 'NINGUNA' | 'PENDIENTE' | 'RESUELTA';
  medicionPendiente?: boolean;
  ultimaIntervencion?: string;
  modified?: string;
  aeo?: { preguntaSinCitar: boolean; citaCompetidor: boolean };
  otroPais?: boolean;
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
  umbralIntervencion: number;
  umbralAuditoria: number;
  umbralMantener: number;
  impresionesMinimas: number;
};

export const CONFIG_POR_DEFECTO: ConfigSeleccion = {
  cooldownDias: 15,
  umbralIntervencion: 75,
  umbralAuditoria: 60,
  umbralMantener: 40,
  impresionesMinimas: 500,
};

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
  desglose['urgencia'] = perfil.obsolescencia ? 10 : 0;
  if (perfil.obsolescencia) senales.push('obsolescencia verificable');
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
  const caida = esCaida(perfil.consultas);

  if (perfil.obsolescencia) {
    return {
      problema: `dato desactualizado: ${perfil.obsolescencia}`,
      consulta: objetivo?.query ?? '',
      cambioMinimo: 'actualizar la cifra, fecha o proceso afectado y su fuente oficial',
      porQue: 'un dato vencido resta confianza y puede inducir a error al empresario',
      noTocar: ['URL', 'slug', 'estructura de H2'],
      kpi: 'clics e impresiones de la URL a 28 días',
      revisionDias: 15,
    };
  }

  if (caida) {
    return {
      problema: `caída de ${Math.abs(Math.round(caida.clics * 100))} % en clics y ${Math.abs(Math.round(caida.impresiones * 100))} % en impresiones`,
      consulta: objetivo?.query ?? '',
      cambioMinimo: 'reforzar la respuesta a la consulta principal y el enlazado interno hacia la URL',
      porQue: 'la página perdió posición y las consultas siguen teniendo demanda',
      noTocar: ['URL', 'slug'],
      kpi: 'clics de la URL a 28 días frente al periodo previo',
      revisionDias: 15,
    };
  }

  if (objetivo && esQuickWin(objetivo, cfg.impresionesMinimas)) {
    return {
      problema: `CTR ${(objetivo.ctr * 100).toFixed(2)} % frente a ${(ctrEsperado(objetivo.position) * 100).toFixed(1)} % esperado en posición ${objetivo.position.toFixed(1)}`,
      consulta: objetivo.query,
      cambioMinimo: 'reescribir title y meta descripción hacia la consulta, sin cambiar la URL',
      porQue: `${objetivo.impressions.toLocaleString('es-MX')} impresiones ya existen: el problema es la promesa, no el contenido`,
      noTocar: ['URL', 'slug', 'H2 existentes'],
      kpi: 'CTR de la URL a 28 días',
      revisionDias: 15,
    };
  }

  if ((perfil.leads ?? 0) > 0) {
    return {
      problema: 'la URL genera leads y no tiene una llamada a la acción verificada',
      consulta: objetivo?.query ?? '',
      cambioMinimo: 'añadir el activo de conversión que exista en el catálogo',
      porQue: 'ya convierte sin ofrecer el siguiente paso',
      noTocar: ['URL', 'slug'],
      kpi: 'leads atribuidos a la URL a 28 días',
      revisionDias: 30,
    };
  }

  return null;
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
  if (perfil.consultas.length === 0) {
    return { estado: 'NEEDS_DATA', url: perfil.url, motivo: 'sin datos de página y consulta en GSC' };
  }

  const ultimo = perfil.ultimaIntervencion ?? intervenidas.get(perfil.url);
  if (ultimo) {
    const dias = diasDesde(ultimo, hoy);
    if (dias < cfg.cooldownDias) {
      return {
        estado: 'DEFERRED_BY_COOLDOWN',
        url: perfil.url,
        esperaDias: cfg.cooldownDias - dias,
        motivo: `intervenida hace ${dias} días`,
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
    return { estado: 'NEEDS_HUMAN_REVIEW', url: perfil.url, motivo: 'intención ambigua: no se decide sin revisión' };
  }

  const puntuacion = puntuar(perfil, cfg);
  const hipotesis = construirHipotesis(perfil, cfg);

  // Las señales materiales mandan sobre el número: un dato vencido o una caída
  // son problemas ciertos; una brecha de CTR exige auditoría antes de tocar.
  const caida = esCaida(perfil.consultas);
  const objetivo = consultaObjetivo(perfil.consultas);
  const quick = objetivo ? esQuickWin(objetivo, cfg.impresionesMinimas) : false;

  if (hipotesis && (perfil.obsolescencia || caida)) {
    return { estado: 'UPDATE_CANDIDATE', url: perfil.url, puntuacion, hipotesis, motivo: perfil.obsolescencia ? 'dato desactualizado verificable' : 'caída material con demanda viva' };
  }
  if (hipotesis && quick && puntuacion.total >= cfg.umbralMantener) {
    return { estado: 'AUDIT_REQUIRED', url: perfil.url, puntuacion, hipotesis, motivo: `brecha de CTR en posición ${objetivo?.position.toFixed(1)}: auditoría antes de tocar` };
  }

  if (puntuacion.total < cfg.umbralMantener) {
    return {
      estado: 'NO_ACTION',
      url: perfil.url,
      puntuacion,
      motivo: `utilidad ${puntuacion.total}/100 por debajo del mínimo (${cfg.umbralMantener})`,
    };
  }
  if (!hipotesis) {
    return {
      estado: puntuacion.total >= cfg.umbralAuditoria ? 'AUDIT_REQUIRED' : 'MAINTAIN',
      url: perfil.url,
      puntuacion,
      motivo: 'sin hipótesis verificable: no se redacta por redactar',
    };
  }
  if (puntuacion.total >= cfg.umbralIntervencion) {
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
      if (d.estado === 'AUDIT_REQUIRED') return 6;
      if (d.estado === 'CREATE_CANDIDATE') return 7;
      return 8;
    }
    const p = d.url ? perfiles.get(d.url) : undefined;
    if (p?.obsolescencia) return 1;
    if (p && esCaida(p.consultas)) return 2;
    if ((p?.leads ?? 0) > 0) return 4;
    if (p?.aeo) return 5;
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

  const sinDatos = ordenadas.find((d) => d.estado === 'NEEDS_DATA');
  if (sinDatos) return sinDatos;

  return {
    estado: 'NO_ACTION',
    motivo: `ninguna URL supera el umbral de utilidad (${cfg.umbralIntervencion}/100) con hipótesis verificable`,
  };
}
