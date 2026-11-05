export type Market = {
  id: string;
  countryCode: string;
  /** false = configurado pero este orquestador no lo corre (otro equipo lo lleva). */
  active?: boolean;
  notes?: string;
  /**
   * Qué hacer si ninguna fuente oficial responde.
   * - `estricta` (por defecto): el trabajo se detiene y queda «necesita_datos».
   * - `con-aviso`: se produce igual, marcado como fuente no verificada.
   * Solo se usa cuando el portal oficial es inalcanzable y el tema no depende
   * de una cifra concreta.
   */
  sourcePolicy?: 'estricta' | 'con-aviso';
  host: string;
  basePath: string;
  locale: string;
  languageCode: string;
  currency: string;
  currencySymbol: string;
  timezone: string;
  gscProperty: string;
  ga4PropertyId: string | null;
  wpSiteKey: string | null;
  /** Tipos de contenido de WordPress que forman el inventario del mercado. */
  wpPostTypes?: string[];
  /** Nombre de ubicación tal como lo espera Ahrefs (p. ej. "Mexico"). */
  dfsLocation: string;
  tone: { person: string; register: string };
  officialSources: string[];
  /** Cómo se llama cada cosa en el país y qué términos de otros países están prohibidos. */
  terminologia?: { usar: string[]; nunca: string[] };
  competitors: string[];
  ctrBenchmarks: Array<{ maxPosition: number; expectedCtr: number }>;
  alerts: {
    minImpressions: number;
    ctrCollapseFactor: number;
    positionDropMin: number;
    quickWinMinPosition: number;
    quickWinMaxPosition: number;
    minQuickWinImpressions: number;
    /** Umbral de ruido: clics potenciales mínimos para que un CTR roto sea alerta. */
    minLostClicks: number;
    /** Días mínimos desde publicación para considerar «sin tracción» un artículo nuevo. */
    thinTractionAgeDays: number;
    /** Impresiones por debajo de las cuales un artículo nuevo no tiene tracción. */
    thinTractionMaxImpressions: number;
    /** A partir de esta edad ya no es «nuevo»: es contenido viejo con otro problema. */
    thinTractionMaxAgeDays: number;
  };
};

export type GscRow = {
  page?: string;
  query?: string;
  /** País en ISO-3 (MEX, COL…) cuando se pide esa dimensión. */
  country?: string;
  device?: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type Metrics = {
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
};

export type AlertKind =
  | 'CTR_COLLAPSE'
  | 'POSITION_DROP'
  | 'IMPRESSION_LOSS'
  | 'QUICK_WIN'
  | 'THIN_TRACTION';

export type Severity = 'ROJO' | 'AMARILLO' | 'VERDE';

/**
 * Señal de SERP para el criterio AEO.
 *
 * Proxy declarado: no medimos citación en motores de respuesta (no hay
 * conector para eso), medimos presencia en el top 10 de Google para la
 * consulta principal. Un motor de respuesta que se apoya en la web
 * difícilmente citará lo que Google no muestra.
 */
export type SerpSignal = {
  query: string;
  /** Posición de Alegra en el top 10 del SERP. null = no aparece. */
  alegraRank: number | null;
  paaCount: number;
  paaQuestions: string[];
  topDomains: string[];
  costUsd: number;
};

export type Alert = {
  kind: AlertKind;
  marketId: string;
  url: string;
  current: Metrics;
  previous: Metrics | null;
  severity: Severity;
  detector: string;
  /** Señales numéricas que sostienen la alerta. Es la evidencia. */
  signals: Record<string, number>;
  /** Frases legibles derivadas de las señales, para el reporte. */
  evidence: string[];
};

export type Decision =
  | 'CREAR_CON_ACTIVO'
  | 'INTERVENIR'
  | 'MAINTAIN'
  | 'DISTRIBUTE'
  | 'BACKLOG'
  | 'DESCARTAR'
  | 'TECHNICAL_REPAIR'
  | 'NEEDS_DATA';

/** Banda de prioridad derivada de la puntuación. No es la acción. */
export type ScoreBand = 'ALTA' | 'MEDIA' | 'BAJA' | 'DESCARTAR';

export type ScoreResult = {
  /** Banda de prioridad: 75+ ALTA, 60–74 MEDIA, 40–59 BAJA, <40 DESCARTAR. */
  band: ScoreBand;
  /** Puntuación normalizada sobre 100, comparable con los umbrales 75/60/40. */
  score: number;
  /** Suma cruda sobre los criterios disponibles (máximo 100). */
  scoreRaw: number;
  maxPossible: number;
  coverage: number;
  criteria: Record<string, { value: number; weight: number; points: number }>;
  missingCriteria: string[];
  penalties: Array<{ code: string; points: number; reason: string }>;
  confidence: number;
};

export type DataGap = {
  source: 'GSC' | 'GA4' | 'WORDPRESS' | 'AHREFS' | 'LITELLM';
  scope: string;
  reason: 'MISSING_CREDENTIAL' | 'API_ERROR' | 'EMPTY_RESULT' | 'NOT_IMPLEMENTED' | 'RATE_LIMITED' | 'BUDGET_EXCEEDED';
  detail?: string;
  blocks: string[];
};

export type RunContext = {
  market: Market;
  now: Date;
  gaps: DataGap[];
};
