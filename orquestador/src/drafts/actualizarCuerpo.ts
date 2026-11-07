/**
 * Escribe SOLO el cuerpo de una entrada publicada.
 *
 * Se usa cuando el cambio no viene del pipeline de publicación (que ya manda
 * título, extracto y meta) sino de un añadido al artículo: el formato de la
 * guía. Enviar únicamente `content` evita que WordPress re-serialice y que
 * Rank Math vuelva a tocar el slug.
 */

import { guardedFetch } from '../connectors/guard.ts';
import type { WpConfig } from '../connectors/wordpress.ts';

/** Cuerpo del request. Se exporta para poder probar que no viaja nada más. */
export function cuerpoSoloContenido(html: string): Record<string, unknown> {
  return { content: html };
}

export function cabeceras(cfg: WpConfig): Record<string, string> {
  return {
    Authorization: `Basic ${Buffer.from(`${cfg.user}:${cfg.password}`).toString('base64')}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'curl/8.7.1',
  };
}

export async function actualizarCuerpo(
  cfg: WpConfig,
  postId: number,
  html: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!html.trim()) return { ok: false, error: 'no hay HTML que escribir' };
  try {
    const res = await guardedFetch(`${cfg.baseUrl}/wp-json/wp/v2/posts/${postId}`, {
      method: 'POST',
      headers: cabeceras(cfg),
      body: JSON.stringify(cuerpoSoloContenido(html)),
    });
    if (!res.ok) return { ok: false, error: `wp ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
