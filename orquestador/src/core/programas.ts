/**
 * Programas editoriales y su rol.
 *
 * IE (blog.alegra.com) es el único programa sobre el que este agente puede
 * actuar. Siempre al Día es una referencia de solo lectura: su rol no depende
 * de que existan o falten credenciales, es una propiedad del programa.
 */

export type RolPrograma = 'PRIMARY' | 'REFERENCE_ONLY';

export type Programa = {
  id: 'IE' | 'SAD';
  host: string;
  role: RolPrograma;
  writable: boolean;
  eligibleForEditorialAction: boolean;
  eligibleForPublication: boolean;
  eligibleForOptimization: boolean;
  eligibleForMerge: boolean;
  eligibleForRedirect: boolean;
};

export const PROGRAMAS: Record<'IE' | 'SAD', Programa> = {
  IE: {
    id: 'IE',
    host: 'blog.alegra.com',
    role: 'PRIMARY',
    writable: true,
    eligibleForEditorialAction: true,
    eligibleForPublication: true,
    eligibleForOptimization: true,
    eligibleForMerge: true,
    eligibleForRedirect: true,
  },
  SAD: {
    id: 'SAD',
    host: 'siemprealdia.co',
    role: 'REFERENCE_ONLY',
    writable: false,
    eligibleForEditorialAction: false,
    eligibleForPublication: false,
    eligibleForOptimization: false,
    eligibleForMerge: false,
    eligibleForRedirect: false,
  },
};

/** Host de un programa, tolerando subdominios (www. o los del mercado). */
export function programaDeHost(hostname: string): Programa | null {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  if (h === 'blog.alegra.com' || h.endsWith('.blog.alegra.com')) return PROGRAMAS.IE;
  if (h === 'siemprealdia.co' || h.endsWith('.siemprealdia.co')) return PROGRAMAS.SAD;
  return null;
}

export function programaDeUrl(url: string): Programa | null {
  try {
    return programaDeHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

export class ProgramaNoEscribible extends Error {
  constructor(programa: string, detalle: string) {
    super(`el programa ${programa} es de solo lectura: ${detalle}`);
    this.name = 'ProgramaNoEscribible';
  }
}

/**
 * Guarda por programa. Se llama antes de cualquier mutación, sin mirar
 * credenciales: si el rol es REFERENCE_ONLY, no hay escritura posible.
 */
export function assertProgramaWritable(programa: Programa | null): void {
  if (!programa) throw new ProgramaNoEscribible('desconocido', 'el host no pertenece a ningún programa reconocido');
  if (programa.role === 'REFERENCE_ONLY' || !programa.writable) {
    throw new ProgramaNoEscribible(programa.id, 'su rol es REFERENCE_ONLY');
  }
}

/** Guarda de destino: la URL de escritura tiene que ser de IE y del mercado activo. */
export function assertDestinoEscribible(url: string, marketPath?: string): void {
  const programa = programaDeUrl(url);
  assertProgramaWritable(programa);
  if (marketPath && marketPath.length > 1) {
    const ruta = new URL(url).pathname;
    const prefijo = marketPath.endsWith('/') ? marketPath : `${marketPath}/`;
    if (!ruta.startsWith(prefijo)) {
      throw new ProgramaNoEscribible(programa!.id, `la URL no pertenece al mercado activo (${prefijo})`);
    }
  }
}

export type UrlsSeparadas = { referenceUrls: string[]; actionableUrls: string[] };

/**
 * Separa evidencia de acción. Las URLs de SAD solo pueden salir en
 * `referenceUrls`; si una aparece como accionable, es un error del job.
 */
export function separarUrls(urls: string[]): UrlsSeparadas {
  const referenceUrls: string[] = [];
  const actionableUrls: string[] = [];
  for (const url of urls) {
    const programa = programaDeUrl(url);
    if (programa?.role === 'REFERENCE_ONLY') referenceUrls.push(url);
    else if (programa?.id === 'IE') actionableUrls.push(url);
  }
  const fuga = actionableUrls.filter((u) => programaDeUrl(u)?.role === 'REFERENCE_ONLY');
  if (fuga.length > 0) throw new ProgramaNoEscribible('SAD', `URL de referencia en la lista accionable: ${fuga[0]}`);
  return { referenceUrls, actionableUrls };
}

/**
 * Se ejecuta justo antes de publicar: ninguna URL accionable puede ser de SAD,
 * y todas tienen que ser del blog y del mercado activo.
 */
export function assertAccionablesSoloIE(urls: string[], marketPath?: string): void {
  for (const url of urls) {
    assertDestinoEscribible(url, marketPath);
  }
}

// ── Decisiones y evidencia de referencia ────────────────────────────────────

/** Decisiones válidas cuando el conflicto es entre IE y Siempre al Día. */
export const DECISIONES_ENTRE_PORTALES = [
  'VALID_OVERLAP',
  'DIFFERENTIATE_IE',
  'REFOCUS_IE',
  'NO_TOCAR_IE',
  'NEEDS_DATA',
  'NEEDS_HUMAN_REVIEW',
] as const;

/** Decisiones que solo pueden aplicarse entre dos URL de IE del mismo mercado. */
export const DECISIONES_SOLO_IE = ['MERGE_PROPOSAL', 'DIFFERENTIATE_ICP', 'DIFFERENTIATE_SECTOR', 'LOCALIZE'] as const;

export type ResultadoDecision = { ok: boolean; motivo?: string; soloDocumento?: boolean };

/**
 * Valida una decisión antes de actuar. Es la guarda que impide que una regla
 * editorial termine tocando SAD: si hay una URL de referencia, solo valen las
 * decisiones entre portales.
 */
export function validarDecision(decision: string, referenceUrls: string[], actionableUrls: string[]): ResultadoDecision {
  const hayReferencia = referenceUrls.some((u) => programaDeUrl(u)?.role === 'REFERENCE_ONLY');
  const accionableSAD = actionableUrls.filter((u) => programaDeUrl(u)?.role === 'REFERENCE_ONLY');

  if (accionableSAD.length > 0) {
    // Falla en el acto: una URL de referencia no puede llegar a la lista accionable.
    throw new ProgramaNoEscribible('SAD', `URL de referencia en la lista accionable: ${accionableSAD[0]}`);
  }
  if (hayReferencia && (DECISIONES_SOLO_IE as readonly string[]).includes(decision)) {
    return { ok: false, motivo: `${decision} no se aplica entre portales` };
  }
  if (hayReferencia && !(DECISIONES_ENTRE_PORTALES as readonly string[]).includes(decision)) {
    return { ok: false, motivo: `${decision} no está permitida en conflictos IE/SAD` };
  }
  if (decision === 'MERGE_PROPOSAL') {
    const mercados = new Set(actionableUrls.map((u) => new URL(u).pathname.split('/')[1] ?? ''));
    if (mercados.size > 1) return { ok: false, motivo: 'MERGE_PROPOSAL exige URLs del mismo mercado' };
    return { ok: true, soloDocumento: true };
  }
  return { ok: true };
}

/** Ficha de referencia de SAD: sin postId, sin payloads, nunca escribible. */
export type ReferenciaSAD = {
  url: string;
  programa: 'SAD';
  role: 'REFERENCE_ONLY';
  writable: false;
  market: string;
  query: string;
  title: string;
  snippet: string;
  publicH1?: string;
  intent: string;
  metricasGSC: { clicks: number; impressions: number; ctr: number; position: number };
  fechaConsulta: string;
  source: string;
};

export function construirReferenciaSAD(datos: {
  url: string;
  market: string;
  query: string;
  title: string;
  snippet: string;
  publicH1?: string;
  intent: string;
  metricasGSC: { clicks: number; impressions: number; ctr: number; position: number };
  source?: string;
}): ReferenciaSAD {
  if (!esSAD(datos.url)) throw new ProgramaNoEscribible('SAD', 'la referencia tiene que ser de siemprealdia.co');
  return {
    url: datos.url,
    programa: 'SAD',
    role: 'REFERENCE_ONLY',
    writable: false,
    market: datos.market,
    query: datos.query,
    title: datos.title,
    snippet: datos.snippet,
    ...(datos.publicH1 ? { publicH1: datos.publicH1 } : {}),
    intent: datos.intent,
    metricasGSC: datos.metricasGSC,
    fechaConsulta: new Date().toISOString(),
    source: datos.source ?? 'gsc',
  };
}

const esSAD = (url: string): boolean => programaDeUrl(url)?.role === 'REFERENCE_ONLY';

/**
 * Intención a partir de la evidencia disponible, en orden: consulta, título,
 * snippet, H1 público. Sin evidencia suficiente no se adivina.
 */
export function resolverIntencion(evidencia: { query: string; title?: string; snippet?: string; publicH1?: string }): string {
  const texto = [evidencia.query, evidencia.title, evidencia.snippet, evidencia.publicH1].filter(Boolean).join(' ').toLowerCase();
  const senales = {
    empresarial: /(empresa|empresario|negocio|factur|impuesto|declaraci|flujo de caja|contabilidad para)/,
    tecnico: /(asiento|partida doble|principio contable|norma de informaci|niif|revisi[oó]n fiscal)/,
    laboral: /(vacaciones|nomina|nómina|liquidaci[oó]n|horas extra|prestaciones)/,
    normativa: /(ley|decreto|resoluci[oó]n|c[oó]digo fiscal|reglamento)/,
  };
  const activas = Object.entries(senales).filter(([, re]) => re.test(texto)).map(([k]) => k);
  if (activas.length === 0) return 'NEEDS_DATA';
  if (activas.length > 1) return 'NEEDS_HUMAN_REVIEW';
  return activas[0]!;
}

/** Adaptadores de WordPress registrados: solo IE. SAD no tiene ninguno. */
export const ADAPTADORES_WORDPRESS = ['IE'] as const;
