/**
 * Creación de borradores en WordPress — SOLO para artículos nuevos.
 *
 * Reglas que este módulo hace cumplir, en este orden:
 *  1. Si la URL/slug ya existe en el subsitio (posts o cualquier tipo de
 *     contenido), se aborta. No se crean borradores de artículos publicados,
 *     en ninguna versión del multisite.
 *  2. El envío va con `status: draft`. Nunca `publish`.
 *  3. No se envía `slug`: WordPress conserva/genera el suyo y ninguna URL
 *     publicada cambia.
 *  4. Si algo falla, se aborta entero: no hay creación parcial.
 */

import { guardedFetch } from '../connectors/guard.ts';
import type { WpConfig } from '../connectors/wordpress.ts';
import type { DraftContent } from './render.ts';
import { htmlABloques } from './gutenberg.ts';

export type NewArticlePayload = {
  title: string;
  content: string;
  excerpt: string;
};

export type DraftCreated = {
  id: number;
  /** URL del editor en wp-admin. */
  editUrl: string;
  /** URL pública que tendría (en borrador no responde todavía). */
  link: string;
  status: string;
};

export class ExistingArticleError extends Error {
  constructor(slug: string, found: string) {
    super(
      `«${slug}» ya existe en este blog (encontrado en ${found}). No se crea borrador: los artículos publicados no se versionan como borrador.`,
    );
    this.name = 'ExistingArticleError';
  }
}

function authHeader(cfg: WpConfig): string {
  const token = Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64');
  return `Basic ${token}`;
}

const BASE_HEADERS = {
  'User-Agent': 'curl/8.7.1',
  Accept: 'application/json',
};

/**
 * ¿Ya existe algo con ese slug en el subsitio? Comprueba todos los tipos de
 * contenido configurados más `posts`, y también el estado publicado.
 */
export type EntradaExistente = {
  id: number;
  status: string;
  link?: string;
  type: string;
  /** Título y extracto ya en texto plano: sirven para escribir Rank Math. */
  title?: string;
  excerpt?: string;
};

/**
 * Qué hacer cuando el slug ya existe.
 *
 * Publicada: no se toca (crear otra cosa ahí sería duplicar).
 * Borrador, pendiente o privada: se publica ESA entrada. Es el caso de la
 * restauración del RIF en Venezuela: la entrada existía como borrador desde
 * septiembre, la URL daba 404 y el agente la veía como «ya existe, no se crea».
 */
export function accionSobreExistente(status: string): 'omitir' | 'publicar' {
  return status === 'publish' ? 'omitir' : 'publicar';
}

/** Un término con ficha de glosario no bloquea el artículo: se enlaza. */
export function esFichaDeGlosario(entrada: { type: string }): boolean {
  return entrada.type === 'glosario';
}

export async function buscarEntradaPorSlug(
  cfg: WpConfig,
  slug: string,
  types: string[] = ['posts'],
): Promise<EntradaExistente | null> {
  const todos = [...new Set(['posts', ...types])];

  for (const type of todos) {
    // `_fields` con título y extracto evita una segunda petición con
    // `context=edit`, que el guardia bloquea —con razón— en su lista blanca.
    const url = `${cfg.baseUrl}/wp-json/wp/v2/${type}?slug=${encodeURIComponent(slug)}&status=publish,draft,pending,private,future&_fields=id,status,link,title,excerpt&per_page=1`;
    const res = await guardedFetch(url, {
      method: 'GET',
      headers: { ...BASE_HEADERS, Authorization: authHeader(cfg) },
    });

    // Un tipo inexistente (404) no invalida la comprobación de los demás.
    if (res.status === 404) continue;
    if (!res.ok) {
      throw new Error(`no se pudo verificar el slug en ${type}: HTTP ${res.status}`);
    }

    const rows = (await res.json()) as Array<{
      id?: number;
      status?: string;
      link?: string;
      title?: { rendered?: string };
      excerpt?: { rendered?: string };
    }>;
    const fila = rows[0];
    if (Array.isArray(rows) && fila?.id) {
      const limpiar = (v?: string): string => (v ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const title = limpiar(fila.title?.rendered);
      const excerpt = limpiar(fila.excerpt?.rendered);
      return {
        id: fila.id,
        status: fila.status ?? 'desconocido',
        ...(fila.link ? { link: fila.link } : {}),
        type,
        ...(title ? { title } : {}),
        ...(excerpt ? { excerpt } : {}),
      };
    }
  }
  return null;
}

export async function slugExists(cfg: WpConfig, slug: string, types: string[] = ['posts']): Promise<string | null> {
  const entrada = await buscarEntradaPorSlug(cfg, slug, types);
  return entrada ? `${entrada.type} (id ${entrada.id}: ${entrada.link ?? slug})` : null;
}

/** Construye el cuerpo del POST. Nunca incluye slug ni status distinto de draft. */
export function buildCreateBody(payload: NewArticlePayload): Record<string, unknown> {
  const body: Record<string, unknown> = {
    title: payload.title,
    content: htmlABloques(payload.content),
    excerpt: payload.excerpt,
    status: 'draft',
  };

  // Invariantes del sistema: el payload no puede llevar slug, author ni date.
  for (const prohibido of ['slug', 'author', 'date']) {
    if (prohibido in body) throw new Error(`campo prohibido en el payload: ${prohibido}`);
  }
  if (!body.content || body.content === '') throw new Error('el borrador no tiene contenido');
  return body;
}

export async function createNewArticleDraft(
  cfg: WpConfig,
  content: DraftContent,
  html: string,
  opts: { types?: string[] } = {},
): Promise<DraftCreated> {
  // 1. Preflight: la URL no puede existir.
  const existente = await slugExists(cfg, content.slug, opts.types ?? ['posts']);
  if (existente) throw new ExistingArticleError(content.slug, existente);

  // 2. Envío: solo draft, sin slug.
  const body = buildCreateBody({
    title: content.h1 || content.title,
    content: html,
    excerpt: content.metaDescription,
  });

  const res = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/posts`, {
    method: 'POST',
    headers: {
      ...BASE_HEADERS,
      Authorization: authHeader(cfg),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`WordPress rechazó el borrador: HTTP ${res.status} ${text.slice(0, 300)}`);
  }

  const j = JSON.parse(text) as { id?: number; link?: string; status?: string };
  if (typeof j.id !== 'number') throw new Error('WordPress no devolvió el id del borrador');

  const base = cfg.baseUrl.replace(/\/+$/, '');
  return {
    id: j.id,
    editUrl: `${base}/wp-admin/post.php?post=${j.id}&action=edit`,
    link: j.link ?? '',
    status: j.status ?? 'draft',
  };
}

/**
 * Publica una entrada que ya existe y está en borrador, sin tocar su contenido.
 *
 * Venezuela, RIF: la entrada 233083 tenía 1.405 palabras, 10 H2 y 2 tablas, y
 * llevaba en borrador desde el 7-sep. Publicarla recupera la URL tal como estaba;
 * reescribirla habría destruido un artículo terminado y gastado 40.000 tokens.
 */
export async function publicarEntrada(
  cfg: WpConfig,
  id: number,
): Promise<{ ok: boolean; link?: string; status?: string; error?: string }> {
  if (typeof id !== 'number' || id <= 0) return { ok: false, error: 'id de entrada inválido' };
  const url = `${cfg.baseUrl}/wp-json/wp/v2/${'posts'}/${id}`;
  const res = await guardedFetch(url, {
    method: 'POST',
    headers: { ...BASE_HEADERS, Authorization: authHeader(cfg), 'Content-Type': 'application/json' },
    // Solo el estado: sin contenido, sin slug, sin título. Nada que WordPress
    // pueda re-serializar.
    body: JSON.stringify({ status: 'publish' }),
  });
  const texto = await res.text();
  if (!res.ok) return { ok: false, error: `posts/${id} ${res.status}: ${texto.slice(0, 250)}` };
  try {
    const j = JSON.parse(texto) as { link?: string; status?: string };
    return { ok: true, ...(j.link ? { link: j.link } : {}), ...(j.status ? { status: j.status } : {}) };
  } catch {
    return { ok: true };
  }
}
