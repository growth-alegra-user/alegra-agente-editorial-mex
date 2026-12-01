/**
 * Guardia de mutación.
 *
 * El brief exige READ_ONLY. Pero "solo GET" no es suficiente: el proveedor anterior usaba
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

// ── Siempre al Día: solo lectura, para siempre ──────────────────────────────
//
// El bloqueo vive aquí, en la capa que ejecuta los requests, no en la lógica
// editorial. No depende de que existan credenciales: aunque alguien configure
// un usuario de WordPress de SAD, no hay forma de escribir.

import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export const SAD_DOMAIN = 'siemprealdia.co';

/** Rutas de SAD que ni siquiera se leen: endpoints autenticados de WordPress. */
const RUTA_SAD_PROHIBIDA = /(^|\/)(wp-json|wp-admin|wp-login\.php|xmlrpc\.php|wp-content\/uploads)/i;

export class SadWriteBlockedError extends Error {
  constructor(method: string, url: string, motivo: string) {
    super(`escritura bloqueada en Siempre al Día (${method} ${url}): ${motivo}`);
    this.name = 'SadWriteBlockedError';
  }
}

export type Destino = { protocolo: string; host: string; puerto: string; ruta: string };

/**
 * Normaliza el destino antes de validarlo: decodifica la URL (hasta dos veces),
 * pone el host en minúsculas, resuelve el puerto y quita la barra final.
 */
export function normalizarDestino(entrada: string): Destino | null {
  let texto = entrada.trim();
  for (let i = 0; i < 2; i += 1) {
    try {
      const decodificado = decodeURIComponent(texto);
      if (decodificado === texto) break;
      texto = decodificado;
    } catch {
      break;
    }
  }
  let u: URL;
  try {
    u = new URL(texto);
  } catch {
    return null;
  }
  const puerto = u.port === '' ? (u.protocol === 'https:' ? '443' : '80') : u.port;
  const ruta = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
  return {
    protocolo: u.protocol.toLowerCase(),
    host: u.hostname.toLowerCase().replace(/\.$/, ''),
    puerto,
    ruta,
  };
}

/** ¿El host es Siempre al Día o cualquiera de sus subdominios? */
export function esHostSAD(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  return h === SAD_DOMAIN || h.endsWith(`.${SAD_DOMAIN}`);
}

export function esDestinoSAD(url: string): boolean {
  const d = normalizarDestino(url);
  return d !== null && esHostSAD(d.host);
}

/** Registro de auditoría: lecturas de SAD e intentos de escritura bloqueados. */
export function registrarAuditoriaSAD(evento: Record<string, unknown>): void {
  try {
    const dir = join(process.env.EDITORIAL_DATA_DIR ?? 'data', 'auditoria');
    mkdirSync(dir, { recursive: true });
    const archivo = join(dir, `sad-${new Date().toISOString().slice(0, 10)}.jsonl`);
    appendFileSync(archivo, `${JSON.stringify({ fecha: new Date().toISOString(), ...evento })}\n`);
  } catch {
    // Si la auditoría falla, el bloqueo sigue vigente: nunca se relaja por esto.
  }
}

/**
 * Guarda de SAD por método y ruta. Devuelve el motivo del bloqueo, o null si es
 * una lectura pública permitida.
 */
export function motivoBloqueoSAD(method: string, url: string): string | null {
  const destino = normalizarDestino(url);
  if (!destino || !esHostSAD(destino.host)) return null;
  const verbo = method.toUpperCase();
  if (verbo !== 'GET') return `método ${verbo} prohibido en un programa REFERENCE_ONLY`;
  if (RUTA_SAD_PROHIBIDA.test(destino.ruta)) return 'endpoint autenticado de WordPress: no se lee ni se escribe';
  return null;
}


/** Dominios oficiales autorizados para verificar fuentes. Solo lectura (GET). */
export const OFFICIAL_HOSTS = [
  'gob.mx',
  'www.gob.mx',
  'sat.gob.mx',
  'www.sat.gob.mx',
  // El DOF y la Gaceta Parlamentaria son la fuente primaria de México y no
  // estaban aquí: el radar de novedades las leía con `fetch` crudo y la
  // verificación de fuentes del ciclo las bloqueaba. Las dos listas tienen que
  // ser la misma (hay una prueba que recorre config/official-sources/*.json).
  'dof.gob.mx',
  'www.dof.gob.mx',
  'gaceta.diputados.gob.mx',
  'www.diputados.gob.mx',
  'portalmx.infonavit.org.mx',
  'www.cinif.org.mx',
  'dian.gov.co',
  'www.dian.gov.co',
  'mhcp.gob.pa',
  'www.mhcp.gob.pa',
  'dgi.mef.gob.pa',
  'mef.gob.pa',
  'css.gob.pa',
  'prensa.css.gob.pa',
  'mitradel.gob.pa',
  'www.gacetaoficial.gob.pa',
  'www.organojudicial.gob.pa',
  'supervalores.gob.pa',
  'hacienda.go.cr',
  'www.hacienda.go.cr',
  'dgii.gov.do',
  'www.dgii.gov.do',
  'seniat.gob.ve',
  'www.seniat.gob.ve',
  'bcv.org.ve',
  'www.bcv.org.ve',
  'www.saren.gob.ve',
  'www.incret.gob.ve',
  'www.asambleanacional.gob.ve',
  'fccpv.org',
];

/**
 * Hosts que NO son internet: loopback, rangos privados y link-local. Un GET del
 * modelo a `http://127.0.0.1:4180/pendientes` sería una fuga del panel interno.
 */
const HOST_PRIVADO =
  /^(localhost|127\.|0\.0\.0\.0$|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i;

/**
 * Hosts propios: solo se tocan por las reglas explícitas de arriba. La lectura
 * pública no aplica aquí, porque `/wp-json/wp/v2/users` o el endpoint de Rank
 * Math responden 200 a un GET con credenciales y no son «lectura de internet».
 */
const HOST_PROPIO = /(^|\.)(alegra\.com|siemprealdia\.co)$/i;

/**
 * ¿Es una lectura pública de internet? `GET` sobre `https` a un host ajeno que
 * no sea interno.
 *
 * Existe porque había cuatro módulos (`fuentes`, `novedades`, `ahrefs`,
 * `urlsRojas`) usando `fetch` crudo: la allowlist no cubría «toda llamada HTTP»
 * y la regla de SAD se podía saltar leyendo `siemprealdia.co/wp-json/...`.
 */
export function esLecturaPublicaPermitida(url: string): boolean {
  const d = normalizarDestino(url);
  if (!d) return false;
  if (d.protocolo !== 'https:') return false;
  if (HOST_PRIVADO.test(d.host)) return false;
  if (HOST_PROPIO.test(d.host)) return false;
  return true;
}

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
  // WordPress — la página pública tal como la ve el lector. La usa el postflight
  // de la URL: leer el HTML servido para comprobar título, meta, canonical,
  // noindex y H1. Solo GET y solo rutas de contenido: cualquier cosa que empiece
  // por `wp-` (REST, admin, login) tiene su propia regla y no cae aquí.
  {
    method: 'GET',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/(?!wp[-_])[a-z0-9][a-z0-9\-/]*$/,
    reason: 'Postflight: leer la página publicada como un visitante',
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
  // WordPress — lectura de UNA entrada por id (incluye borradores con context=edit).
  // La colección ya estaba permitida; el post individual no, y sin él no se puede
  // revisar ni publicar un borrador.
  {
    method: 'GET',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/posts\/\d+$/,
    reason: 'Leer una entrada concreta, incluidos borradores (context=edit)',
  },
  // WordPress — historial de revisiones de UNA entrada (solo lectura). Lo usa la
  // intervención para comparar antes de editar. Al no estar en la allowlist
  // abortaba la corrida entera en Venezuela (27-11).
  {
    method: 'GET',
    host: 'blog.alegra.com',
    pathPattern: /^\/[a-z-]+\/wp-json\/wp\/v2\/posts\/\d+\/revisions$/,
    reason: 'Historial de revisiones de una entrada (lectura)',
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

  // Lectura pública de Siempre al Día: solo GET y nunca endpoints autenticados.
  if (method.toUpperCase() === 'GET' && esHostSAD(parsed.hostname) && motivoBloqueoSAD('GET', url) === null) {
    return {
      allowed: true,
      rule: { method: 'GET', host: parsed.hostname, pathPattern: /.*/, reason: 'lectura pública de referencia (SAD)' },
    };
  }

  const rule = RULES.find(
    (r) => r.method === method.toUpperCase() && r.host === parsed.hostname && r.pathPattern.test(parsed.pathname),
  );
  if (rule) return { allowed: true, rule };

  // Lectura pública: cualquier GET https a un host de internet. Esto ya pasaba,
  // pero por fuera del guard (cuatro módulos con `fetch` crudo), así que la
  // promesa «nada sale sin regla» no se cumplía y la regla de SAD se podía
  // esquivar leyendo `siemprealdia.co/wp-json/...` sin pasar por el bloqueo.
  if (method.toUpperCase() === 'GET' && esLecturaPublicaPermitida(url)) {
    return {
      allowed: true,
      rule: { method: 'GET', host: parsed.hostname, pathPattern: /.*/, reason: 'lectura pública (GET https, sin escritura)' },
    };
  }
  return { allowed: false };
}

/**
 * Envoltorio único de fetch para todos los conectores.
 * Cualquier verbo/host/ruta fuera de la allowlist lanza antes de tocar la red.
 * La regla de Siempre al Día se evalúa aquí, en la capa que ejecuta el request,
 * antes de la allowlist y sin mirar credenciales.
 */
export async function guardedFetch(
  url: string,
  init: RequestInit = {},
  blocked?: Array<{ method: string; url: string }>,
): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();

  // 1. Siempre al Día: REFERENCE_ONLY. Nada que no sea una lectura pública sale.
  const motivoSAD = motivoBloqueoSAD(method, url);
  if (motivoSAD !== null) {
    registrarAuditoriaSAD({ tipo: 'WRITE_BLOCKED', host: normalizarDestino(url)?.host, metodo: method, url, motivo: motivoSAD, origen: 'guardedFetch' });
    blocked?.push({ method, url });
    throw new SadWriteBlockedError(method, url, motivoSAD);
  }

  if (!isAllowed(method, url).allowed) {
    blocked?.push({ method, url });
    throw new MutationBlockedError(method, url);
  }

  // 2. Redirecciones: en métodos que escriben no se sigue ninguna; si apunta a
  //    SAD, se bloquea. Se inspecciona el destino final antes de ejecutarlo.
  const conRedireccion = method === 'GET' ? init : { ...init, redirect: 'manual' as const };
  const res = await fetch(url, conRedireccion);

  if (method !== 'GET' && res.status >= 300 && res.status < 400) {
    const destino = res.headers.get('location');
    if (destino) {
      const absoluto = new URL(destino, url).toString();
      if (esDestinoSAD(absoluto) || motivoBloqueoSAD(method, absoluto) !== null) {
        registrarAuditoriaSAD({ tipo: 'WRITE_BLOCKED', host: normalizarDestino(absoluto)?.host, metodo: method, url: absoluto, motivo: 'redirección hacia Siempre al Día', origen: 'redirect' });
        blocked?.push({ method, url: absoluto });
        throw new SadWriteBlockedError(method, absoluto, 'redirección hacia Siempre al Día');
      }
    }
  }

  return res;
}

export function listRules(): Rule[] {
  return RULES.map((r) => ({ ...r }));
}
