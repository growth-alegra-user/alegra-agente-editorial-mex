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
  notes?: string;
  /**
   * Se cita aunque el servidor no pueda comprobarla.
   *
   * El SENIAT devuelve 403 a todo lo que venga de fuera de Venezuela, incluso
   * con un navegador real: es una limitación del servidor, no una duda sobre la
   * fuente. Marcarla en el catálogo del mercado permite citar el enlace oficial
   * y declarar la limitación, en vez de dejar ese mercado sin poder escribir
   * cuerpo. Nunca se aplica por defecto.
   */
  noVerificable?: boolean;
};

/**
 * Algunos portales oficiales rechazan el user-agent por defecto de las
 * librerías (SENIAT devuelve 403 con curl). Se presenta como un navegador.
 */
const NAVEGADOR =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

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

  const probar = async (s: OfficialSource, respaldo: boolean) => {
    try {
      const res = await guardedFetch(s.url, { method: 'GET', headers: { 'User-Agent': NAVEGADOR } });
      if (res.ok) {
        verified.push({ ...s, verifiedAt: new Date().toISOString().slice(0, 10), verifiedHttp: res.status });
        if (respaldo) limits.push(`${s.institution} respondió como fuente de respaldo: cubre el tema de forma general, no la consulta exacta`);
      } else if (s.noVerificable) {
        verified.push({ ...s, verifiedAt: new Date().toISOString().slice(0, 10), verifiedHttp: res.status });
        limits.push(
          `${s.institution} respondió HTTP ${res.status}: el enlace se cita como fuente oficial, pero el servidor no pudo comprobar su contenido. No afirmes cifras que no estén confirmadas por otra vía`,
        );
      } else {
        limits.push(`${s.url} respondió HTTP ${res.status}`);
      }
    } catch (err) {
      if (s.noVerificable) {
        verified.push({ ...s, verifiedAt: new Date().toISOString().slice(0, 10), verifiedHttp: 0 });
        limits.push(
          `${s.institution} no se pudo alcanzar (${(err as Error).message}): el enlace se cita como fuente oficial, pero el servidor no pudo comprobar su contenido`,
        );
      } else {
        limits.push(`${s.url} no se pudo verificar: ${(err as Error).message}`);
      }
    }
  };

  for (const s of candidatas) await probar(s, false);

  // Si ninguna fuente del tema responde se intenta el resto del catálogo del
  // mercado: mejor una fuente oficial general que ninguna, declarándolo.
  if (verified.length === 0) {
    const respaldo = catalogo.filter((s) => !candidatas.some((c) => c.id === s.id));
    for (const s of respaldo) await probar(s, true);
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
