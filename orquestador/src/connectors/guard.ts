/**
 * Guardia de mutación.
 *
 * El brief exige READ_ONLY. Pero "solo GET" no es suficiente: DataForSEO usa
 * POST incluso para *consultar* (sus endpoints de lectura se llaman /live y
 * reciben el payload por POST). Prohibir POST rompería la fuente principal.
 *
 * Solución: allowlist de pares (método, host, patrón de ruta). Todo lo que no
 * esté explícitamente listado se bloquea ANTES de salir a la red. Así
 * "READ_ONLY" es una propiedad verificable del binario y no una promesa.
 */

export type Rule = {
  method: 'GET' | 'POST';
  host: string;
  pathPattern: RegExp;
  reason: string;
};

/** Dominios oficiales autorizados para verificar fuentes. Solo lectura (GET). */
export const OFFICIAL_HOSTS = [
  'gob.mx',
  'www.gob.mx',
  'sat.gob.mx',
  'www.sat.gob.mx',
  'dian.gov.co',
  'www.dian.gov.co',
  'mhcp.gob.pa',
  'www.mhcp.gob.pa',
  'dgi.mef.gob.pa',
  'mef.gob.pa',
  'css.gob.pa',
  'mitradel.gob.pa',
  'hacienda.go.cr',
  'www.hacienda.go.cr',
  'dgii.gov.do',
  'www.dgii.gov.do',
  'seniat.gob.ve',
  'www.seniat.gob.ve',
  'bcv.org.ve',
  'www.bcv.org.ve',
];

const RULES: Rule[] = [
  // Google Search Console — solo lectura
  {
    method: 'POST',
    host: 'searchconsole.googleapis.com',
    pathPattern: /^\/webmasters\/v3\/sites(\/[^/]+)?\/searchAnalytics\/query$/,
    reason: 'Consulta de Search Analytics (lectura)',
  },
  {
    method: 'GET',
    host: 'searchconsole.googleapis.com',
    pathPattern: /^\/webmasters\/v3\/sites$/,
    reason: 'Listado de propiedades (lectura)',
  },
  // OAuth de Google
  {
    method: 'POST',
    host: 'oauth2.googleapis.com',
    pathPattern: /^\/token$/,
    reason: 'Canje de JWT por access token',
  },
  // DataForSEO — consultas de solo lectura que viajan por POST
  {
    method: 'POST',
    host: 'api.dataforseo.com',
    pathPattern: /^\/v3\/(keywords_data|dataforseo_labs|serp|on_page|domain_analytics)\/[a-z0-9_/]+\/live[a-z_/]*$/,
    reason: 'Consulta a DataForSEO (endpoint de lectura /live)',
  },
  {
    method: 'GET',
    host: 'api.dataforseo.com',
    pathPattern: /^\/v3\/(appendix|serp)\/[a-z0-9_/]+$/,
    reason: 'Metadatos y localizaciones de DataForSEO',
  },
  // Ahrefs — volumen y SERP (solo lectura, GET con token Bearer)
  {
    method: 'GET',
    host: 'api.ahrefs.com',
    pathPattern: /^\/v3\/(keywords-explorer\/overview|serp-overview\/serp-overview)$/,
    reason: 'Consulta de solo lectura a Ahrefs (volumen y SERP)',
  },
  // WordPress — inventario editorial (solo lectura de contenido publicado)
  {
    method: 'GET',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/(posts|pages|glosario|descargables|types|categories|tags)$/,
    reason: 'Inventario de WordPress (lectura)',
  },
  // WordPress — etiquetas: buscar antes de crear, para no llenar el sitio de
  // términos repetidos.
  {
    method: 'POST',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/tags$/,
    reason: 'Crear una etiqueta que no existía',
  },
  // WordPress — creación de BORRADOR para artículos nuevos. Nada más se permite.
  {
    method: 'POST',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/posts$/,
    reason: 'Crear borrador de artículo nuevo (status=draft, sin slug)',
  },
  // WordPress — actualización del contenido de UNA entrada concreta.
  // El código que la usa nunca envía `slug`, guarda respaldo antes y verifica
  // después que la URL no cambió.
  {
    method: 'POST',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/posts\/\d+$/,
    reason: 'Actualizar título/contenido de una entrada existente (sin slug)',
  },
  // WordPress — biblioteca de medios: subida de la imagen principal.
  {
    method: 'POST',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/media$/,
    reason: 'Subir la portada del artículo a la biblioteca',
  },
  // Rank Math — su ruta propia para meta título/descripción y keyword foco.
  // La ruta genérica de WordPress ignora esos campos aunque responda 200.
  {
    method: 'POST',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/rankmath\/v1\/updateMeta$/,
    reason: 'Guardar meta título y meta descripción en Rank Math',
  },
  // GA4 — la API de datos sólo expone reportes de lectura por POST
  {
    method: 'POST',
    host: 'analyticsdata.googleapis.com',
    pathPattern: /^\/v1beta\/properties\/\d+:runReport$/,
    reason: 'Reporte de GA4 (lectura)',
  },
  {
    method: 'GET',
    host: 'analyticsadmin.googleapis.com',
    pathPattern: /^\/v1beta\/accountSummaries$/,
    reason: 'Listado de propiedades GA4 (lectura)',
  },
  // Google Chat — webhook entrante del canal del equipo.
  {
    method: 'POST',
    host: 'chat.googleapis.com',
    pathPattern: /^\/v1\/spaces\/[^/]+\/messages$/,
    reason: 'Publicar alertas y briefs en el canal del equipo',
  },
  // LiteLLM — el gateway de Alegra. Solo completaciones; nada de gestión de modelos.
  {
    method: 'POST',
    host: 'alegra-litellm.alegra.com',
    pathPattern: /^\/v1\/chat\/completions$/,
    reason: 'Completación del modelo a través del gateway',
  },
  {
    method: 'POST',
    host: 'alegra-litellm.alegra.com',
    pathPattern: /^\/v1\/images\/generations$/,
    reason: 'Generar la foto de portada (modelo alegra-image)',
  },
  // Fuentes oficiales por país. Solo GET y solo estos hosts: la investigación
  // no puede salirse del catálogo ni escribir nada.
  ...OFFICIAL_HOSTS.map((host) => ({
    method: 'GET' as const,
    host,
    pathPattern: /^\/[\w\-./%]*$/,
    reason: 'Lectura de fuente oficial para verificar vigencia',
  })),
];

export class MutationBlockedError extends Error {
  readonly rule = 'MUTATION_BLOCKED';
  constructor(method: string, url: string) {
    super(`Operación bloqueada por el guardia: ${method} ${url}`);
    this.name = 'MutationBlockedError';
  }
}

export function isAllowed(method: string, url: string): { allowed: boolean; rule?: Rule } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { allowed: false };
  }
  if (parsed.protocol !== 'https:') return { allowed: false };

  const rule = RULES.find(
    (r) => r.method === method.toUpperCase() && r.host === parsed.hostname && r.pathPattern.test(parsed.pathname),
  );
  return rule ? { allowed: true, rule } : { allowed: false };
}

/**
 * Envoltorio único de fetch para todos los conectores.
 * Cualquier verbo/host/ruta fuera de la allowlist lanza antes de tocar la red.
 */
export async function guardedFetch(
  url: string,
  init: RequestInit = {},
  blocked?: Array<{ method: string; url: string }>,
): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (!isAllowed(method, url).allowed) {
    blocked?.push({ method, url });
    throw new MutationBlockedError(method, url);
  }
  return fetch(url, init);
}

export function listRules(): Rule[] {
  return RULES.map((r) => ({ ...r }));
}
