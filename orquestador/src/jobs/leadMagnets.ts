/**
 * Lead magnets: módulo interno del orquestador.
 *
 * HERMES no construye ni publica herramientas. Decide si una herramienta YA
 * publicada sirve para este artículo, o si conviene recomendar una nueva para
 * producirla a mano en Claude. Todo determinista: sin modelo.
 */

export type EstadoCatalogo = 'EMPTY_VERIFIED' | 'UNAVAILABLE' | 'NOT_CONFIGURED';

export type EstadoLeadMagnet =
  | 'NEEDS_DATA'
  | 'EXISTING_LEAD_MAGNET_REUSE'
  | 'NEW_LEAD_MAGNET_RECOMMENDATION'
  | 'NO_LEAD_MAGNET_NEEDED'
  | 'NEEDS_HUMAN_REVIEW';

export type TipoHerramienta =
  | 'checklist'
  | 'plantilla'
  | 'matriz'
  | 'calendario'
  | 'calculadora'
  | 'simulador'
  | 'arbol_decision'
  | 'diagnostico'
  | 'prevalidador'
  | 'guia_descargable'
  | 'formulario';

export type Herramienta = {
  id: string;
  title: string;
  publicUrl: string;
  postId?: number;
  program: 'IE' | 'SAD';
  market: string;
  type: TipoHerramienta;
  status: 'publish' | 'draft' | 'private';
  targetIcp: 'empresario' | 'contador';
  primaryIntent: string;
  topics: string[];
  /** Países donde la lógica es válida. ["*"] si es neutral. */
  applicableCountries: string[];
  description: string;
  inputs: string[];
  outputs: string[];
  lastVerifiedAt?: string;
};

export type Reutilizacion = {
  toolId: string;
  title: string;
  publicUrl: string;
  whyRelevant: string;
  userNeedSolved: string;
  suggestedPlacement: string;
  suggestedAnchorText: string;
  proposedCta: string;
  marketCompatibility: string;
  verificationDate: string;
};

export type Recomendacion = {
  recommendationId: string;
  type: TipoHerramienta;
  proposedTitle: string;
  market: string;
  targetIcp: 'empresario';
  funnelStage: string;
  priority: 'alta' | 'media' | 'baja';
  userProblem: string;
  whyNow: string;
  objective: string;
  inputs: string[];
  outputs: string[];
  requiredFields: string[];
  requiredLogic: string[];
  requiredSections: string[];
  officialSources: string[];
  regulatoryWarnings: string[];
  suggestedPlacement: string;
  proposedCta: string;
  relatedArticles: string[];
  conversionGoal: string;
  successKpi: string;
  productionNotesForClaude: string;
};

export type DecisionLeadMagnet = {
  estado: EstadoLeadMagnet;
  motivo: string;
  reutilizacion?: Reutilizacion;
  recomendacion?: Recomendacion;
};

/** Herramientas que nunca se reutilizan entre países. */
const DEPENDIENTE_PAIS: TipoHerramienta[] = ['calculadora', 'calendario', 'matriz', 'prevalidador', 'plantilla'];

const normal = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

const parecido = (a: string, b: string): number => {
  const ta = new Set(normal(a).split(' ').filter((w) => w.length > 3));
  const tb = new Set(normal(b).split(' ').filter((w) => w.length > 3));
  if (ta.size === 0 || tb.size === 0) return 0;
  let comunes = 0;
  for (const w of ta) if (tb.has(w)) comunes += 1;
  return comunes / Math.min(ta.size, tb.size);
};

/** ¿La herramienta puede usarse en este mercado? */
export function compatibleConMercado(h: Herramienta, market: string): boolean {
  if (h.program !== 'IE') return false;
  if (h.status !== 'publish' || h.publicUrl.length === 0) return false;
  if (h.targetIcp !== 'empresario') return false;
  const neutral = h.applicableCountries.includes('*');
  if (h.market === market) return true;
  if (neutral && !DEPENDIENTE_PAIS.includes(h.type)) return true;
  return false;
}

/**
 * Decide el lead magnet del artículo. No fuerza herramienta si no aporta.
 */
export function decidirLeadMagnet(e: {
  catalogo: Herramienta[];
  market: string;
  intencion: string;
  keyword: string;
  /** Recomendaciones ya propuestas (para no duplicar). */
  recomendacionesPrevias?: Array<{ market: string; tipo: TipoHerramienta; intencion: string }>;
  /** ¿La intención se beneficia de una herramienta? */
  intencionAccionable?: boolean;
  /** El artículo ya trae una herramienta o prevalidador propio. */
  yaTieneHerramienta?: boolean;
  /** Estado real del catálogo: vacío verificado, inaccesible o sin configurar. */
  catalogoEstado?: EstadoCatalogo;
  today?: Date;
}): DecisionLeadMagnet {
  const hoy = (e.today ?? new Date()).toISOString().slice(0, 10);

  const candidatas = e.catalogo
    .filter((h) => compatibleConMercado(h, e.market))
    .map((h) => ({ h, score: Math.max(parecido(e.keyword, h.title), ...h.topics.map((t) => parecido(e.keyword, t))) }))
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score);

  const mejor = candidatas[0]?.h;
  if (mejor) {
    return {
      estado: 'EXISTING_LEAD_MAGNET_REUSE',
      motivo: `herramienta publicada del mercado ${mejor.market} relacionada con la intención`,
      reutilizacion: {
        toolId: mejor.id,
        title: mejor.title,
        publicUrl: mejor.publicUrl,
        whyRelevant: `cubre «${mejor.topics[0] ?? mejor.primaryIntent}» y el lector la necesita para actuar`,
        userNeedSolved: mejor.description,
        suggestedPlacement: 'después de la sección de ejecución',
        suggestedAnchorText: mejor.title,
        proposedCta: `Usar ${mejor.title}`,
        marketCompatibility: mejor.market === e.market ? `mismo mercado (${mejor.market})` : 'herramienta regional neutral',
        verificationDate: mejor.lastVerifiedAt ?? hoy,
      },
    };
  }

  if (e.yaTieneHerramienta) {
    return { estado: 'NO_LEAD_MAGNET_NEEDED', motivo: 'el artículo ya incluye un activo interactivo: se preserva, no se recomienda otro' };
  }

  // Un catálogo que no se pudo leer no significa «no hay herramientas».
  if (e.catalogoEstado && e.catalogoEstado !== 'EMPTY_VERIFIED') {
    return {
      estado: 'NEEDS_DATA',
      motivo:
        e.catalogoEstado === 'NOT_CONFIGURED'
          ? 'el catálogo de herramientas del mercado no está configurado: no se puede decidir'
          : 'no se pudo consultar el catálogo de herramientas del mercado',
    };
  }

  if (e.intencionAccionable === false) {
    return { estado: 'NO_LEAD_MAGNET_NEEDED', motivo: 'la intención no se resuelve con una herramienta: no aportaría' };
  }

  const duplicada = (e.recomendacionesPrevias ?? []).some(
    (r) => r.market === e.market && parecido(r.intencion, e.intencion) >= 0.7,
  );
  if (duplicada) {
    return { estado: 'NO_LEAD_MAGNET_NEEDED', motivo: 'ya existe una recomendación para esta intención en este mercado' };
  }

  const tipo = /calendario|fecha|plazo|vencimiento/i.test(e.keyword)
    ? 'calendario'
    : /calcul|cuanto|porcentaje|tasa/i.test(e.keyword)
      ? 'calculadora'
      : /compar|versus|vs|mejor/i.test(e.keyword)
        ? 'matriz'
        : /requisito|paso|checklist|documento/i.test(e.keyword)
          ? 'checklist'
          : 'checklist';

  return {
    estado: 'NEW_LEAD_MAGNET_RECOMMENDATION',
    motivo: 'no hay herramienta publicada que resuelva la acción del lector',
    recomendacion: {
      recommendationId: `lm-${e.market}-${normal(e.keyword).replace(/ /g, '-').slice(0, 40)}`,
      type: tipo,
      proposedTitle: `${e.keyword.charAt(0).toUpperCase()}${e.keyword.slice(1)}: ${tipo} para empresas`,
      market: e.market,
      targetIcp: 'empresario',
      funnelStage: 'MOFU',
      priority: 'media',
      userProblem: `el lector necesita aplicar «${e.keyword}» y no tiene con qué`,
      whyNow: 'la intención es accionable y no existe activo que la resuelva',
      objective: `que el empresario complete «${e.keyword}» sin depender de un contador`,
      inputs: ['datos de la empresa', 'periodo'],
      outputs: ['resultado aplicable'],
      requiredFields: ['mercado', 'ejercicio fiscal'],
      requiredLogic: ['validar contra fuente oficial del mercado'],
      requiredSections: ['formulario', 'resultado', 'fuente'],
      officialSources: [],
      regulatoryWarnings: ['verificar vigencia antes de publicar'],
      suggestedPlacement: 'después de la sección de ejecución',
      proposedCta: `Descargar ${tipo}`,
      relatedArticles: [],
      conversionGoal: 'descarga',
      successKpi: 'descargas y clics al CTA a 28 días',
      productionNotesForClaude: `Construir ${tipo} para ${e.market} sobre «${e.keyword}». No se publica desde HERMES: requiere producción manual y revisión de fuente oficial.`,
    },
  };
}

/** Texto para el aviso del chat. */
export function bloqueAviso(d: DecisionLeadMagnet): string {
  if (d.estado === 'EXISTING_LEAD_MAGNET_REUSE' && d.reutilizacion) {
    return ['🎁 LEAD MAGNET: reutiliza herramienta', `· ${d.reutilizacion.title}`, `· ${d.reutilizacion.publicUrl}`, `· ${d.reutilizacion.proposedCta}`].join('\n');
  }
  if (d.estado === 'NEW_LEAD_MAGNET_RECOMMENDATION' && d.recomendacion) {
    return ['🎁 LEAD MAGNET: recomendación (pendiente de producción manual en Claude)', `· ${d.recomendacion.type}: ${d.recomendacion.proposedTitle}`, `· ${d.recomendacion.recommendationId}`, '· No se enlaza: todavía no existe'].join('\n');
  }
  if (d.estado === 'NEEDS_DATA') return `🎁 LEAD MAGNET: sin decisión (${d.motivo})`;
  return `🎁 LEAD MAGNET: no aplica (${d.motivo})`;
}
