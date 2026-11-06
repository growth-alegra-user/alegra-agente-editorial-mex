/**
 * Publicación en WordPress: subir la portada, crear entradas nuevas y
 * actualizar entradas existentes.
 *
 * Regla absoluta: una entrada ya publicada NUNCA recibe `slug`. El slug solo se
 * envía al crear contenido nuevo, donde la URL no existe todavía. Después de
 * actualizar se comprueba que el slug devuelto sea el mismo que tenía.
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

import { guardedFetch } from '../connectors/guard.ts';
import { assertDestinoEscribible } from '../core/programas.ts';
import type { WpConfig } from '../connectors/wordpress.ts';

const auth = (cfg: WpConfig): Record<string, string> => ({
  Authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`,
});

export type SubidaMedia = { ok: boolean; id?: number; url?: string; error?: string };

/** Sube la imagen principal y la deja en la biblioteca del subsitio. */
export async function subirMedia(cfg: WpConfig, ruta: string, titulo: string): Promise<SubidaMedia> {
  try {
    const bytes = readFileSync(ruta);
    const forma = new FormData();
    forma.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), basename(ruta));
    forma.append('title', titulo.slice(0, 180));
    forma.append('alt_text', titulo.slice(0, 180));

    const res = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/media`, {
      method: 'POST',
      headers: auth(cfg),
      body: forma,
    });
    const texto = await res.text();
    if (!res.ok) return { ok: false, error: `media ${res.status}: ${texto.slice(0, 200)}` };
    const j = JSON.parse(texto) as { id?: number; source_url?: string };
    return { ok: true, ...(j.id ? { id: j.id } : {}), ...(j.source_url ? { url: j.source_url } : {}) };
  } catch (err) {
    return { ok: false, error: `media: ${(err as Error).message}` };
  }
}

export type EntradaPublicada = {
  ok: boolean;
  postId?: number;
  link?: string;
  slug?: string;
  /** publish | draft, tal como quedó en WordPress. */
  estado?: string;
  error?: string;
  /** true si WordPress ignoró los metadatos de Rank Math. */
  metaSinAplicar?: boolean;
};

type Campos = {
  titulo: string;
  /** Si se omite, el contenido de la entrada no se toca (cambio de título/meta). */
  html?: string;
  extracto: string;
  mediaId?: number;
  metaTitulo?: string;
  metaDescripcion?: string;
  estado?: 'publish' | 'draft';
  slug?: string;
  categorias?: number[];
  etiquetas?: number[];
};

/**
 * Cuerpo que se envía a WordPress. Se exporta para probar dos cosas que no
 * pueden fallar nunca: que sin HTML no se envía `content` (no se borra el
 * cuerpo) y que en una actualización no se envía `slug`.
 */
export function cuerpo(c: Campos, conMeta: boolean, conSlug: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    title: c.titulo,
    excerpt: c.extracto,
    status: c.estado ?? 'publish',
  };
  // Sin `content` en el cuerpo, WordPress deja el contenido intacto. Es lo
  // correcto para una intervención de título y meta: reenviar el HTML lo hace
  // re-serializar y cambia los bloques que el plan pedía conservar.
  if (c.html) body.content = c.html;
  if (c.mediaId) body.featured_media = c.mediaId;
  if (c.categorias && c.categorias.length > 0) body.categories = c.categorias;
  if (c.etiquetas && c.etiquetas.length > 0) body.tags = c.etiquetas;
  if (conSlug && c.slug) body.slug = c.slug;
  if (conMeta && (c.metaTitulo || c.metaDescripcion)) {
    body.meta = {
      ...(c.metaTitulo ? { rank_math_title: c.metaTitulo } : {}),
      ...(c.metaDescripcion ? { rank_math_description: c.metaDescripcion } : {}),
    };
  }
  return body;
}

async function enviar(cfg: WpConfig, url: string, body: Record<string, unknown>): Promise<Response> {
  // Punto exacto previo al request: el destino tiene que ser del programa IE.
  // Si alguien apunta cfg.baseUrl a Siempre al Día, esto lanza antes de enviar.
  assertDestinoEscribible(url);
  return guardedFetch(url, {
    method: 'POST',
    headers: { ...auth(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Crea una entrada nueva. Aquí el slug SÍ se envía: la URL aún no existe. */
export async function crearEntrada(cfg: WpConfig, c: Campos): Promise<EntradaPublicada> {
  const url = `${cfg.baseUrl}/wp-json/wp/v2/posts`;
  try {
    let res = await enviar(cfg, url, cuerpo(c, true, true));
    let texto = await res.text();
    let metaSinAplicar = false;

    // Si el sitio no acepta meta de Rank Math por REST, se reintenta sin ella:
    // el extracto y el contenido siguen siendo válidos.
    if (!res.ok && (res.status === 400 || res.status === 403)) {
      metaSinAplicar = true;
      res = await enviar(cfg, url, cuerpo(c, false, true));
      texto = await res.text();
    }
    if (!res.ok) return { ok: false, error: `posts ${res.status}: ${texto.slice(0, 300)}` };

    const j = JSON.parse(texto) as { id?: number; link?: string; slug?: string; status?: string };
    return { ok: true, ...(j.id ? { postId: j.id } : {}), ...(j.link ? { link: j.link } : {}), ...(j.slug ? { slug: j.slug } : {}), ...(j.status ? { estado: j.status } : {}), metaSinAplicar };
  } catch (err) {
    return { ok: false, error: `crear: ${(err as Error).message}` };
  }
}

/**
 * Etiquetas: busca la que ya existe y solo crea la que falta. Se envían como
 * «Cufe», «empresas», «empresario»… términos cortos que agrupan el tema.
 */
export async function asegurarEtiquetas(cfg: WpConfig, nombres: string[]): Promise<number[]> {
  const ids: number[] = [];
  const vistos = new Set<string>();
  for (const nombre of nombres) {
    const limpio = nombre.trim().slice(0, 60);
    if (limpio.length < 3) continue;
    const clave = limpio.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    try {
      const slug = clave.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      const busqueda = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/tags?slug=${encodeURIComponent(slug)}&per_page=1`, {
        method: 'GET',
        headers: auth(cfg),
      });
      if (busqueda.ok) {
        const encontrados = (await busqueda.json()) as Array<{ id?: number }>;
        if (encontrados[0]?.id) {
          ids.push(encontrados[0].id);
          continue;
        }
      }
      const creada = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/tags`, {
        method: 'POST',
        headers: { ...auth(cfg), 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: limpio }),
      });
      if (creada.ok) {
        const j = (await creada.json()) as { id?: number };
        if (j.id) ids.push(j.id);
      }
    } catch {
      // Una etiqueta que falla no debe impedir publicar.
    }
  }
  return ids;
}

/**
 * Rank Math guarda su meta por su propia ruta REST (`/rankmath/v1/updateMeta`).
 * La ruta de WordPress ignora esos campos aunque responda 200, así que este es
 * el único camino fiable: meta título, meta descripción y keyword foco.
 */
/**
 * Slug de una entrada, leído por la ruta permitida (`/posts?include=`).
 */
async function leerSlug(cfg: WpConfig, postId: number): Promise<string | null> {
  try {
    const res = await guardedFetch(
      `${cfg.baseUrl}/wp-json/wp/v2/posts?include=${postId}&per_page=1&_fields=slug`,
      { method: 'GET', headers: auth(cfg) },
    );
    if (!res.ok) return null;
    const filas = (await res.json()) as Array<{ slug?: string }>;
    return filas[0]?.slug ?? null;
  } catch {
    return null;
  }
}

export async function guardarMetaSeo(
  cfg: WpConfig,
  postId: number,
  m: { titulo: string; descripcion: string; keyword: string },
  opts: { slugEsperado?: string } = {},
): Promise<{ ok: boolean; error?: string; slugRestaurado?: boolean }> {
  try {
    const res = await guardedFetch(`${cfg.baseUrl}/wp-json/rankmath/v1/updateMeta`, {
      method: 'POST',
      headers: { ...auth(cfg), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        objectID: postId,
        objectType: 'post',
        meta: {
          rank_math_title: m.titulo,
          rank_math_description: m.descripcion,
          rank_math_focus_keyword: m.keyword,
        },
      }),
    });
    const texto = await res.text();
    if (!res.ok) return { ok: false, error: `rankmath ${res.status}: ${texto.slice(0, 200)}` };

    // Rank Math reescribe el slug al guardar: quita palabras vacías. La entrada
    // del RIF pasó de `/rif-en-seniat` a `/rif-seniat` (6-nov) y con ella se fue
    // la URL que tenía un millón de impresiones. Si el slug cambió, se devuelve.
    if (opts.slugEsperado) {
      const actual = await leerSlug(cfg, postId);
      if (actual && actual !== opts.slugEsperado) {
        // Cambiar el slug está prohibido en todo el sistema; aquí se cambia para
        // deshacer un cambio que no debió ocurrir.
        const vuelta = await enviar(cfg, `${cfg.baseUrl}/wp-json/wp/v2/posts/${postId}`, { slug: opts.slugEsperado });
        if (!vuelta.ok) {
          return { ok: false, error: `Rank Math cambió el slug a «${actual}» y no se pudo devolver a «${opts.slugEsperado}»: HTTP ${vuelta.status}` };
        }
        return { ok: true, slugRestaurado: true };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `rankmath: ${(err as Error).message}` };
  }
}

/**
 * Actualiza una entrada existente. Nunca envía slug: cambiar el slug rompe la
 * URL y con ella las redirecciones. Devuelve el slug que quedó para verificarlo.
 */
export async function actualizarEntrada(
  cfg: WpConfig,
  postId: number,
  c: Omit<Campos, 'slug' | 'estado'>,
): Promise<EntradaPublicada> {
  const url = `${cfg.baseUrl}/wp-json/wp/v2/posts/${postId}`;
  try {
    let res = await enviar(cfg, url, cuerpo({ ...c, estado: 'publish' }, true, false));
    let texto = await res.text();
    let metaSinAplicar = false;

    if (!res.ok && (res.status === 400 || res.status === 403)) {
      metaSinAplicar = true;
      res = await enviar(cfg, url, cuerpo({ ...c, estado: 'publish' }, false, false));
      texto = await res.text();
    }
    if (!res.ok) return { ok: false, error: `posts/${postId} ${res.status}: ${texto.slice(0, 300)}` };

    const j = JSON.parse(texto) as { id?: number; link?: string; slug?: string; status?: string };
    return { ok: true, ...(j.id ? { postId: j.id } : {}), ...(j.link ? { link: j.link } : {}), ...(j.slug ? { slug: j.slug } : {}), ...(j.status ? { estado: j.status } : {}), metaSinAplicar };
  } catch (err) {
    return { ok: false, error: `actualizar: ${(err as Error).message}` };
  }
}
