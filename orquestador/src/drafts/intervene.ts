/**
 * Intervención de una entrada publicada.
 *
 * Secuencia obligatoria, en este orden:
 *   1. Leer la entrada viva (id, slug, título, contenido, extracto).
 *   2. Guardar copia de seguridad íntegra antes de cualquier cambio.
 *   3. Calcular el diff contra la propuesta y escribir el informe.
 *   4. Solo con `aplicar: true`: PATCH de title/content/excerpt.
 *      El slug NUNCA se envía.
 *   5. Postflight: releer y verificar que la URL no cambió y que el contenido sí.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { guardedFetch } from '../connectors/guard.ts';
import type { WpConfig } from '../connectors/wordpress.ts';
import { extractHeadings, countWords, stripTags } from './seo.ts';

export type LivePost = {
  id: number;
  slug: string;
  link: string;
  status: string;
  modified: string;
  /** Fecha de publicacion original (no la de edicion). */
  publicado: string;
  title: string;
  content: string;
  excerpt: string;
};

function authHeader(cfg: WpConfig): string {
  return `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`;
}

const H = { 'User-Agent': 'curl/8.7.1', Accept: 'application/json' };

/**
 * Lee la entrada viva por slug. Devuelve null si no existe.
 *
 * Se pide `context=edit` para recibir `content.raw`: la fuente guardada. Con
 * `content.rendered` llegaba el HTML ya filtrado por WordPress y los plugins,
 * así que al reescribir el cuerpo se guardaba el índice del plugin dentro del
 * artículo y se perdían los delimitadores de bloque — la entrada quedaba como
 * una sola pieza de HTML imposible de editar (visto en cuatro entradas de
 * México, 18-nov). Si el sitio no permite `raw`, se usa el render como respaldo.
 */
export async function fetchLivePost(
  cfg: WpConfig,
  slug: string,
  types: string[] = ['posts'],
  estados: string[] = ['publish'],
): Promise<LivePost | null> {
  for (const type of types) {
    // `estados` existe para poder leer un BORRADOR que acabamos de escribir: el
    // postflight y la restauración necesitan verlo, y con `status=publish` fijo
    // el pipeline no podía verificar lo que él mismo acababa de guardar.
    const filtro = estados.join(',');
    const url = `${cfg.baseUrl}/wp-json/wp/v2/${type}?slug=${encodeURIComponent(slug)}&status=${encodeURIComponent(filtro)}&per_page=1&context=edit`;
    const res = await guardedFetch(url, { method: 'GET', headers: { ...H, ...{ Authorization: authHeader(cfg) } } });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`no se pudo leer la entrada: HTTP ${res.status}`);

    const rows = (await res.json()) as Array<{
      id?: number;
      slug?: string;
      link?: string;
      status?: string;
      date?: string;
      modified?: string;
      title?: { raw?: string; rendered?: string };
      content?: { raw?: string; rendered?: string };
      excerpt?: { raw?: string; rendered?: string };
    }>;

    const p = rows[0];
    if (!p || typeof p.id !== 'number') continue;

    return {
      id: p.id,
      slug: p.slug ?? slug,
      link: p.link ?? '',
      status: p.status ?? 'publish',
      modified: p.modified ?? '',
      publicado: p.date ?? '',
      title: p.title?.raw ?? p.title?.rendered ?? '',
      content: p.content?.raw ?? p.content?.rendered ?? '',
      excerpt: p.excerpt?.raw ?? p.excerpt?.rendered ?? '',
    };
  }
  return null;
}

export type RevisionHistorica = { id: number; modified: string; html: string };

/**
 * Revisiones de una entrada, de la más nueva a la más antigua.
 *
 * Se leen con `context=edit` para tener el HTML sin filtrar. Si WordPress no las
 * expone (permisos o tipo de contenido sin revisiones) devuelve una lista vacía:
 * no poder recuperar no es un error del ciclo, solo una puerta que no existe.
 */
export async function fetchRevisions(cfg: WpConfig, postId: number, limite = 10): Promise<RevisionHistorica[]> {
  if (!postId) return [];
  const url = `${cfg.baseUrl}/wp-json/wp/v2/posts/${postId}/revisions?per_page=${limite}&context=edit`;
  const res = await guardedFetch(url, { method: 'GET', headers: { ...H, Authorization: authHeader(cfg) } });
  if (!res.ok) return [];
  const rows = (await res.json()) as Array<{ id?: number; modified?: string; content?: { raw?: string; rendered?: string } }>;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is { id: number } & typeof r => typeof r.id === 'number')
    .map((r) => ({ id: r.id, modified: r.modified ?? '', html: r.content?.raw ?? r.content?.rendered ?? '' }))
    .filter((r) => r.html.trim() !== '');
}

export type InterventionDiff = {
  url: string;
  slug: string;
  id: number;
  title: { before: string; after: string; changed: boolean };
  meta: { before: string; after: string; changed: boolean };
  words: { before: number; after: number };
  headings: { before: { h2: number; h3: number }; after: { h2: number; h3: number } };
  contentChanged: boolean;
};

export function diffIntervention(live: LivePost, prop: { title: string; metaDescription: string; h1: string }, html: string): InterventionDiff {
  const hb = extractHeadings(live.content);
  const ha = extractHeadings(html);

  return {
    url: live.link,
    slug: live.slug,
    id: live.id,
    title: { before: stripTags(live.title), after: prop.title, changed: stripTags(live.title) !== prop.title },
    meta: { before: stripTags(live.excerpt), after: prop.metaDescription, changed: stripTags(live.excerpt) !== prop.metaDescription },
    words: { before: countWords(live.content), after: countWords(html) },
    headings: {
      before: { h2: hb.filter((x) => x.level === 2).length, h3: hb.filter((x) => x.level === 3).length },
      after: { h2: ha.filter((x) => x.level === 2).length, h3: ha.filter((x) => x.level === 3).length },
    },
    contentChanged: true,
  };
}

export function backupDir(baseDir: string, slug: string): string {
  return join(baseDir, slug);
}

export function saveBackup(dir: string, live: LivePost, now = new Date()): { json: string; html: string } {
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const json = join(dir, `antes-${stamp}.json`);
  const html = join(dir, `antes-${stamp}.html`);
  writeFileSync(json, JSON.stringify(live, null, 2), 'utf8');
  writeFileSync(html, live.content, 'utf8');
  return { json, html };
}

export function renderDiffMarkdown(d: InterventionDiff): string {
  const l: string[] = [];
  l.push(`# Intervención — ${d.slug}`);
  l.push('');
  l.push(`**URL (no cambia):** ${d.url}`);
  l.push(`**ID de la entrada:** ${d.id}`);
  l.push('');
  l.push('| Campo | Antes | Después |');
  l.push('| --- | --- | --- |');
  l.push(`| Título | ${d.title.before} | ${d.title.after} |`);
  l.push(`| Meta / extracto | ${d.meta.before.slice(0, 90) || '(vacío)'} | ${d.meta.after.slice(0, 90)} |`);
  l.push(`| Palabras | ${d.words.before} | ${d.words.after} |`);
  l.push(`| H2 | ${d.headings.before.h2} | ${d.headings.after.h2} |`);
  l.push(`| H3 | ${d.headings.before.h3} | ${d.headings.after.h3} |`);
  l.push('');
  l.push('## Lo que NO se toca');
  l.push('');
  l.push('- El slug y la URL de la entrada.');
  l.push('- Canonical, robots, schema y redirecciones.');
  l.push('- El estado: la entrada sigue publicada, no pasa a borrador.');
  l.push('');
  l.push('## Cómo se aplica');
  l.push('');
  l.push('Solo con `--aplicar`, y antes se guarda copia íntegra del contenido actual en esta misma carpeta.');
  return l.join('\n');
}

/**
 * Imágenes del contenido publicado que la propuesta NO incluye.
 * Regla del sistema: una intervención no puede borrar activos del original
 * (infografías, capturas) aunque reescriba el texto.
 */
export function missingImages(liveHtml: string, newHtml: string): string[] {
  const srcs = (h: string): string[] =>
    [...h.matchAll(/<img[^>]+src="([^"]+)"/g)]
      .map((m) => (m[1] ?? '').split('/').pop() ?? '')
      .filter((f) => f !== '');

  const nuevos = new Set(srcs(newHtml));
  return [...new Set(srcs(liveHtml))].filter((f) => !nuevos.has(f));
}

/** PATCH de contenido. `title` y `excerpt` solo si se piden explícitamente. Nunca slug. */
export async function applyIntervention(
  cfg: WpConfig,
  id: number,
  payload: { content: string; title?: string; excerpt?: string },
): Promise<{ ok: boolean; status: number; detail: string }> {
  const body: Record<string, unknown> = { content: payload.content };
  if (payload.title) body.title = payload.title;
  if (payload.excerpt) body.excerpt = payload.excerpt;
  if ('slug' in body) throw new Error('prohibido enviar slug');

  const res = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/posts/${id}`, {
    method: 'POST', // WordPress acepta POST en /posts/<id> como actualización
    headers: { ...H, Authorization: authHeader(cfg), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  if (!res.ok) return { ok: false, status: res.status, detail: text.slice(0, 300) };

  const j = JSON.parse(text) as { slug?: string; link?: string };
  return { ok: true, status: res.status, detail: `slug=${j.slug} link=${j.link}` };
}
