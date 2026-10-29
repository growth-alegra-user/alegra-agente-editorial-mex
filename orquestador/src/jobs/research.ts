/**
 * Investigación de fuentes oficiales por país.
 *
 * Regla: si no hay fuente verificable, NO se devuelve dato. El paso falla
 * explícitamente y el trabajo queda en `necesita_datos`, nunca como hecho.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { guardedFetch } from '../connectors/guard.ts';

export type OfficialSource = {
  id: string;
  title: string;
  institution: string;
  url: string;
  publishedAt?: string;
  covers: string[];
  verifiedAt?: string;
  verifiedHttp?: number;
};

export type ResearchResult = {
  ok: boolean;
  sources: OfficialSource[];
  /** Fuentes del catálogo que respondieron 200 en esta pasada. */
  verified: OfficialSource[];
  error?: string;
  limits: string[];
};

export function loadCatalog(configDir: string, marketId: string): OfficialSource[] {
  const path = join(configDir, `${marketId}.json`);
  if (!existsSync(path)) return [];
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as OfficialSource[];
  } catch {
    return [];
  }
}

/** Elige las fuentes del catálogo que cubren el tema de la consulta. */
export function matchSources(sources: OfficialSource[], query: string): OfficialSource[] {
  const q = query.toLowerCase();
  const directas = sources.filter((s) => s.covers.some((c) => q.includes(c.toLowerCase()) || c.toLowerCase().includes(q)));
  return directas.length > 0 ? directas : sources.slice(0, 1);
}

/**
 * Verifica en vivo que la fuente responde. No descarga y parsea el contenido:
 * confirma existencia y deja la cita con fecha de consulta.
 */
export async function researchOfficial(configDir: string, marketId: string, query: string): Promise<ResearchResult> {
  const limits: string[] = [];
  const catalogo = loadCatalog(configDir, marketId);

  if (catalogo.length === 0) {
    return {
      ok: false,
      sources: [],
      verified: [],
      error: `no hay catálogo de fuentes oficiales para «${marketId}» (config/official-sources/${marketId}.json)`,
      limits: ['sin catálogo no se puede citar nada; el dato no debe escribirse'],
    };
  }

  const candidatas = matchSources(catalogo, query);
  const verified: OfficialSource[] = [];

  for (const s of candidatas) {
    try {
      const res = await guardedFetch(s.url, { method: 'GET', headers: { 'User-Agent': 'curl/8.7.1' } });
      if (res.ok) {
        verified.push({ ...s, verifiedAt: new Date().toISOString().slice(0, 10), verifiedHttp: res.status });
      } else {
        limits.push(`${s.url} respondió HTTP ${res.status}`);
      }
    } catch (err) {
      limits.push(`${s.url} no se pudo verificar: ${(err as Error).message}`);
    }
  }

  if (verified.length === 0) {
    return {
      ok: false,
      sources: candidatas,
      verified,
      error: 'ninguna fuente oficial respondió correctamente',
      limits,
    };
  }

  limits.push('se verifica existencia y estado HTTP; no se extrae ni resume el contenido de la fuente');
  return { ok: true, sources: candidatas, verified, limits };
}
