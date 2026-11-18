/**
 * Completitud editorial: matriz de cobertura por tipo de contenido y gate.
 *
 * La puerta de 76 puntos SEO NO es completitud. Son dos validaciones separadas
 * y publicar exige que las dos pasen.
 */

export type TipoEditorial =
  | 'CONCEPT_GUIDE'
  | 'PROCEDURE_GUIDE'
  | 'TAX_OR_COMPLIANCE_GUIDE'
  | 'CALENDAR_OR_DEADLINE'
  | 'COMPARISON'
  | 'CALCULATION_GUIDE'
  | 'SECTOR_GUIDE';

export type Nivel = 'MUST_COVER' | 'SHOULD_COVER' | 'CONDITIONAL' | 'OUT_OF_SCOPE';

export type Requisito = {
  id: string;
  nivel: Nivel;
  descripcion: string;
  /** Cómo se comprueba de forma determinista sobre el HTML. */
  comprobar: (html: string) => boolean;
};

export type Matriz = {
  tipo: TipoEditorial;
  market: string;
  requisitos: Requisito[];
};

const t = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
const hay = (html: string, ...palabras: string[]): boolean => palabras.some((p) => t(html).includes(p));

/**
 * Sujetos obligados: la frase tiene que nombrar a quién le toca, no solo decir
 * que algo es obligatorio. «El libro diario es obligatorio» no dice quién
 * cumple; «los comerciantes y las sociedades mercantiles deben llevarlo» sí.
 *
 * Se exige sujeto + verbo de obligación en la MISMA frase: así «Alegra ayuda a
 * las empresas a llevar su contabilidad» no pasa por aplicabilidad. Y no sirve
 * «obligatorio» como sustituto: es el adjetivo, no el sujeto.
 */
const RE_SUJETO =
  /\b(empresas?|comerciantes?|sociedades?(?: (?:mercantiles|anonimas|de responsabilidad))?|personas? (?:naturales?|jur[ií]dicas?)|contribuyentes?|sujetos? pasivos?|negocios?|pymes?|patronos?|emprendedores?|profesionales?|locatarios?|arrendadores?)\b/;
const RE_OBLIGA =
  /\b(deben?|deber[aá]n?|deber[ií]an?|obligad[oa]s?|est[aá]n obligad[oa]s?|est[aá] obligad[oa]|aplica|aplican|corresponde|corresponden|exigen?|est[aá]n sujetos?|est[aá] sujeto)\b/;

export const sujetosObligados = (html: string): boolean =>
  t(html)
    .split(/[.;:!?]+/)
    .some((frase) => RE_SUJETO.test(frase) && RE_OBLIGA.test(frase));
const tablas = (html: string): number => (html.match(/<table/gi) ?? []).length;
const pasos = (html: string): boolean => /<(ol|ul)[\s\S]*?<li/i.test(html) || /\d\.\s/.test(t(html));

/**
 * ¿Este host es de una autoridad pública?
 *
 * Antes esto era una lista cerrada de ocho dominios y el resultado fue el peor
 * posible: el catálogo de fuentes de México entrega `www.gob.mx/sat/...` al
 * redactor, el sistema lo inyecta y la puerta lo rechazaba por no estar en la
 * lista (MX, 18-nov: «remisiones», tres intentos perdidos por `fuente_oficial`).
 * La misma lista dejaba fuera `css.gob.pa`, `www.saren.gob.ve` y
 * `www.asambleanacional.gob.ve`, que están en el catálogo de su mercado.
 *
 * Regla: cuenta el dominio público del país (gob.mx, gob.pa, gob.ve, gov.co…) y
 * cualquier dominio que el catálogo del mercado declare oficial. Un blog, una
 * consultora o un medio de prensa siguen sin contar, que es lo que esta puerta
 * protege.
 */
const DOMINIO_PUBLICO = /^(gob|gov|gub)\.[a-z]{2,3}$/i;

export function esDominioOficial(url: string, extra: readonly string[] = []): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return false;
  }
  if (extra.some((d) => host === d || host.endsWith(`.${d}`))) return true;
  const partes = host.split('.');
  return DOMINIO_PUBLICO.test(partes.slice(-2).join('.'));
}

const fuenteOficial = (html: string, extra: readonly string[] = []): boolean =>
  [...html.matchAll(/href="(https?:\/\/[^"]+)"/gi)].some((m) => esDominioOficial(m[1]!, extra));

/** Dominios que en una comparativa no son «el producto comparado». */
const NO_ES_PRODUCTO = /^(blog\.alegra\.com|(www\.)?(sat\.gob\.mx|dof\.gob\.mx|dgi\.mef\.gob\.pa|mef\.gob\.pa|gacetaoficial\.gob\.pa|seniat\.gob\.ve|bcv\.org\.ve|imprenta\.gob\.ve|facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com))$/i;

/**
 * Páginas de los productos comparados: dominios externos distintos, sin contar
 * el blog propio ni los portales oficiales. En «Alegra vs Contalink» la
 * evidencia son las dos páginas de producto, no un portal del Estado.
 */
const dominiosDeProducto = (html: string): string[] => {
  const hosts = new Set<string>();
  for (const m of html.matchAll(/href="(https?:\/\/[^"]+)"/gi)) {
    try {
      const host = new URL(m[1]!).hostname.toLowerCase().replace(/^www\./, '');
      if (NO_ES_PRODUCTO.test(host)) continue;
      hosts.add(host);
    } catch {
      /* href mal formado: no cuenta como enlace */
    }
  }
  return [...hosts];
};

const REQ = (id: string, nivel: Nivel, descripcion: string, comprobar: (h: string) => boolean): Requisito => ({ id, nivel, descripcion, comprobar });

const FUENTE_OFICIAL = REQ('fuente_oficial', 'MUST_COVER', 'al menos una fuente oficial del país', (h) => fuenteOficial(h));

const COMUNES: Requisito[] = [
  REQ('respuesta_directa', 'MUST_COVER', 'la introducción responde la pregunta central', (h) => (h.match(/<p[^>]*>[\s\S]*?<\/p>/i)?.[0] ?? '').length > 120),
  REQ('activo_diferencial', 'MUST_COVER', 'tabla, cálculo, checklist o comparación', (h) => tablas(h) > 0 || pasos(h) || /calculadora|simulador/i.test(h)),
  REQ('errores_o_riesgos', 'SHOULD_COVER', 'errores frecuentes o riesgos', (h) => hay(h, 'error', 'errores', 'sanción', 'sanción', 'riesgo', 'multa')),
  REQ('faq', 'SHOULD_COVER', 'preguntas frecuentes reales', (h) => /preguntas frecuentes/i.test(h)),
  REQ('interlinks', 'SHOULD_COVER', 'enlaces internos del mismo mercado', (h) => (h.match(/href="https:\/\/blog\.alegra\.com/gi) ?? []).length >= 2),
];

const POR_TIPO: Record<TipoEditorial, Requisito[]> = {
  CONCEPT_GUIDE: [
    FUENTE_OFICIAL,
    REQ('definicion', 'MUST_COVER', 'definición directa', (h) => hay(h, 'es ', 'consiste', 'se refiere', 'significa')),
    REQ('aplicabilidad', 'MUST_COVER', 'a quién aplica', sujetosObligados),
    REQ('ejemplo', 'SHOULD_COVER', 'ejemplo o caso', (h) => hay(h, 'ejemplo', 'por ejemplo')),
  ],
  PROCEDURE_GUIDE: [
    FUENTE_OFICIAL,
    REQ('requisitos', 'MUST_COVER', 'requisitos previos', (h) => hay(h, 'requisito', 'necesitas', 'documentos')),
    REQ('pasos', 'MUST_COVER', 'pasos ordenados', (h) => pasos(h)),
    REQ('resultado', 'SHOULD_COVER', 'resultado esperado', (h) => hay(h, 'resultado', 'obtendrás', 'queda')),
  ],
  TAX_OR_COMPLIANCE_GUIDE: [
    FUENTE_OFICIAL,
    REQ('sujetos', 'MUST_COVER', 'sujetos obligados', (h) => hay(h, 'obligad', 'sujetos', 'contribuyentes', 'quiénes')),
    REQ('obligaciones', 'MUST_COVER', 'obligaciones concretas', (h) => hay(h, 'declarar', 'presentar', 'pagar', 'obligación')),
    REQ('vigencia', 'MUST_COVER', 'fecha o vigencia', (h) => /\b(20\d\d)\b/.test(h) || hay(h, 'vigencia', 'vigente', 'plazo')),
    REQ('consecuencias', 'SHOULD_COVER', 'consecuencias verificadas', (h) => hay(h, 'sanción', 'multa', 'recargo')),
    REQ('excepciones', 'CONDITIONAL', 'excepciones si aplican', (h) => hay(h, 'excepción', 'salvo', 'no aplica')),
  ],
  CALENDAR_OR_DEADLINE: [
    FUENTE_OFICIAL,
    REQ('fechas', 'MUST_COVER', 'fechas o regla para obtenerlas', (h) => /\b\d{1,2}\s+de\s+[a-záéíóú]+/i.test(h) || /\b(20\d\d)\b/.test(h)),
    REQ('calendario', 'MUST_COVER', 'tabla o calendario', (h) => tablas(h) > 0),
    REQ('preparacion', 'SHOULD_COVER', 'qué preparar antes', (h) => hay(h, 'prepara', 'antes', 'ten listo')),
  ],
  // Una comparativa de productos no tiene portal oficial del ramo: exigirle
  // «fuente oficial» la condena a fallar siempre y empuja al redactor a citar
  // un organismo que no tiene nada que ver. Su evidencia son las páginas de los
  // productos comparados.
  COMPARISON: [
    REQ('tabla', 'MUST_COVER', 'tabla comparativa de criterios', (h) => tablas(h) > 0),
    REQ('criterios', 'MUST_COVER', 'criterios explícitos', (h) => hay(h, 'criterio', 'diferencia', 'ventaja', 'desventaja')),
    REQ('enlaces_productos', 'MUST_COVER', 'enlaces a las páginas de los productos comparados (≥2 dominios)', (h) => dominiosDeProducto(h).length >= 2),
    REQ('recomendacion', 'SHOULD_COVER', 'recomendación por escenario', (h) => hay(h, 'conviene', 'recomend', 'si tu empresa')),
    REQ('fuente_oficial', 'OUT_OF_SCOPE', 'no aplica: en una comparativa la evidencia son las páginas de producto', () => true),
  ],
  CALCULATION_GUIDE: [
    FUENTE_OFICIAL,
    REQ('formula', 'MUST_COVER', 'fórmula o criterio', (h) => hay(h, 'fórmula', 'se calcula', 'multiplica', 'porcentaje')),
    REQ('ejemplo', 'MUST_COVER', 'ejemplo trabajado', (h) => /\d/.test(h) && hay(h, 'ejemplo', 'supongamos', 'si vendes')),
    REQ('variables', 'SHOULD_COVER', 'variables explicadas', (h) => hay(h, 'variable', 'base', 'tasa', 'tipo')),
  ],
  SECTOR_GUIDE: [
    REQ('contexto', 'MUST_COVER', 'contexto sectorial real', (h) => hay(h, 'sector', 'industria', 'giro')),
    REQ('obligaciones', 'MUST_COVER', 'obligaciones del sector', (h) => hay(h, 'obligación', 'requisito', 'permiso', 'registro')),
    REQ('ejemplo', 'SHOULD_COVER', 'ejemplo del sector', (h) => hay(h, 'ejemplo', 'caso')),
  ],
};

/** Señales que deciden el tipo ANTES de exigir nada. */
export const esTemaComparativo = (texto: string): boolean =>
  /\bvs\b|versus|comparativ|comparaci|alternativa|mejor (software|programa|app)/i.test(texto);

/**
 * Clasificación determinista del tipo editorial. Clasificar mal condena el
 * artículo a fallar siempre: una comparativa evaluada como guía fiscal exige
 * una fuente oficial que para ese tema no existe.
 */
export function clasificarTipoEditorial(senales: string[]): TipoEditorial {
  const texto = senales.filter(Boolean).join(' ');
  if (esTemaComparativo(texto)) return 'COMPARISON';
  if (/calendario|fecha l[ií]mite|plazo|vencimiento|cu[aá]ndo se paga/i.test(texto)) return 'CALENDAR_OR_DEADLINE';
  if (/calculadora|simulador|c[oó]mo calcular/i.test(texto)) return 'CALCULATION_GUIDE';
  if (/impuesto|declaraci|fiscal|sat|dgi|seniat|tributari/i.test(texto)) return 'TAX_OR_COMPLIANCE_GUIDE';
  if (/paso a paso|procedimiento|c[oó]mo (hacer|tramitar|solicitar)/i.test(texto)) return 'PROCEDURE_GUIDE';
  return 'CONCEPT_GUIDE';
}

export function matrizCobertura(
  tipo: TipoEditorial,
  market: string,
  o: { minProductos?: number; dominiosOficiales?: readonly string[]; fuenteOficialOpcional?: boolean } = {},
): Matriz {
  // El número de fichas de producto lo decide quien las puede aportar: si el
  // SERP solo devolvió una página real, exigir dos condena el artículo a fallar
  // por un enlace que nadie puede fabricar sin inventarlo.
  const minProductos = Math.max(1, o.minProductos ?? 2);
  const propios =
    tipo === 'COMPARISON'
      ? POR_TIPO.COMPARISON.map((r) =>
          r.id === 'enlaces_productos'
            ? {
                ...r,
                descripcion: `enlaces a las páginas de los productos comparados (≥${minProductos} dominio(s))`,
                comprobar: (h: string): boolean => dominiosDeProducto(h).length >= minProductos,
              }
            : r,
        )
      : POR_TIPO[tipo];
  /**
   * La fuente oficial se comprueba con los dominios del mercado, no con una
   * lista fija: el catálogo es el que sabe qué portal es la autoridad de ese país.
   *
   * Y solo baja de nivel cuando el tema no tiene autoridad competente: una guía
   * de concepto o de sector (qué es una nota de remisión) puede no tener portal
   * oficial, y exigirla obliga al redactor a citar un trámite que no viene al
   * caso. En materia fiscal, de plazos, de trámite o de cálculo sigue siendo
   * obligatoria: ahí siempre hay una autoridad que responde.
   */
  const sinAutoridad = (tipo === 'CONCEPT_GUIDE' || tipo === 'SECTOR_GUIDE') && o.fuenteOficialOpcional === true;
  const ajustados = propios.map((r) =>
    r.id === 'fuente_oficial'
      ? {
          ...r,
          nivel: r.nivel === 'OUT_OF_SCOPE' ? r.nivel : sinAutoridad ? ('SHOULD_COVER' as Nivel) : r.nivel,
          ...(sinAutoridad ? { descripcion: `${r.descripcion} (opcional: este tema no tiene autoridad competente en el catálogo)` } : {}),
          comprobar: (h: string): boolean => fuenteOficial(h, o.dominiosOficiales ?? []),
        }
      : r,
  );
  return { tipo, market, requisitos: [...COMUNES, ...ajustados] };
}

export type EstadoCompletitud =
  | 'COMPLETE'
  | 'INCOMPLETE_COVERAGE'
  | 'EVIDENCE_REQUIRED'
  | 'ASSET_REQUIRED';

export type ResultadoCompletitud = {
  estado: EstadoCompletitud;
  aprobado: boolean;
  faltantes: Array<{ id: string; nivel: Nivel; descripcion: string }>;
};

/** Gate de completitud: un MUST_COVER ausente bloquea aunque el SEO esté en 90. */
export function gateCompletitud(html: string, matriz: Matriz): ResultadoCompletitud {
  const faltantes = matriz.requisitos
    .filter((r) => r.nivel === 'MUST_COVER' || r.nivel === 'SHOULD_COVER')
    .filter((r) => !r.comprobar(html))
    .map((r) => ({ id: r.id, nivel: r.nivel, descripcion: r.descripcion }));

  const must = faltantes.filter((f) => f.nivel === 'MUST_COVER');
  if (must.length === 0) return { estado: 'COMPLETE', aprobado: true, faltantes };

  const estado: EstadoCompletitud = must.some((m) => m.id === 'fuente_oficial' || m.id === 'enlaces_productos')
    ? 'EVIDENCE_REQUIRED'
    : must.some((m) => m.id === 'activo_diferencial' || m.id === 'tabla' || m.id === 'calendario')
      ? 'ASSET_REQUIRED'
      : 'INCOMPLETE_COVERAGE';

  return { estado, aprobado: false, faltantes };
}

/**
 * AEO estructural: se valida sin consultar motores externos. El monitoreo de
 * motores queda en UNAVAILABLE mientras no haya conexión válida.
 */
export type ResultadoAeo = { aeoStructural: number; faltantes: string[]; engineMonitoring: 'UNAVAILABLE' };

export function aeoEstructural(html: string): ResultadoAeo {
  const faltantes: string[] = [];
  const puntos: Array<[string, boolean]> = [
    ['respuesta_directa', (html.match(/<p[^>]*>[\s\S]*?<\/p>/i)?.[0] ?? '').length > 120],
    ['definicion_extraible', hay(html, 'es ', 'consiste', 'significa')],
    ['pasos_claros', pasos(html)],
    ['tabla_citable', tablas(html) > 0],
    ['preguntas_conversacionales', /\?<\/h[23]>/i.test(html)],
    ['fuente_respaldada', fuenteOficial(html)],
  ];
  let ok = 0;
  for (const [id, cumple] of puntos) {
    if (cumple) ok += 1;
    else faltantes.push(id);
  }
  return { aeoStructural: Math.round((ok / puntos.length) * 100), faltantes, engineMonitoring: 'UNAVAILABLE' };
}
