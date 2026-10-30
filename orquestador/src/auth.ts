/** Autenticación con Google: una sola cuenta de servicio para todos los mercados. */

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getAccessToken, loadServiceAccount, SCOPE_GA4 } from './connectors/gsc.ts';

export const ROOT = resolve(import.meta.dirname, '..');

/** Quita las comillas envolventes de un valor de `.env`. */
export function stripQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

/** Carga el .env local sin dependencias externas. */
export function loadEnv(): void {
  try {
    for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (!m || !m[1]) continue;
      // `WP_USER="ana"` debe valer `ana`, no `"ana"`: con comillas la cabecera
      // Basic de WordPress se construye mal y responde «invalid_username».
      const value = stripQuotes(m[2] ?? '');
      if (process.env[m[1]] === undefined) process.env[m[1]] = value;
    }
  } catch {
    /* sin .env: se usan las variables del entorno */
  }
}

export function serviceAccountPath(): string {
  const p = process.env.GSC_SA_PATH;
  if (!p) {
    throw new Error(
      'Falta GSC_SA_PATH (ruta al JSON de la cuenta de servicio). Ejemplo: export GSC_SA_PATH="C:/ruta/cuenta-servicio.json"',
    );
  }
  return p;
}

/**
 * Credenciales de Google.
 *
 * Tres formas, en orden de preferencia:
 *  1. `GSC_SA_JSON_B64`: el JSON en base64. Se usa en servidores donde no se
 *     quiere dejar archivos con credenciales en el disco.
 *  2. `GSC_SA_JSON`: el JSON tal cual, en una sola línea.
 *  3. `GSC_SA_PATH`: ruta al archivo (desarrollo local).
 */
export function serviceAccount(): ReturnType<typeof loadServiceAccount> {
  const b64 = process.env.GSC_SA_JSON_B64?.trim();
  if (b64) return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));

  const raw = process.env.GSC_SA_JSON?.trim();
  if (raw) return JSON.parse(raw);

  return loadServiceAccount(serviceAccountPath());
}

/**
 * Un solo token para toda la corrida. Pedir uno por mercado multiplicaría
 * llamadas al endpoint de OAuth sin ninguna ventaja.
 */
export async function getGscAccessToken(now: Date): Promise<{ token: string; email: string }> {
  const sa = serviceAccount();
  const token = await getAccessToken(sa, now);
  return { token, email: sa.client_email };
}

/** Token con scope analytics.readonly, para GA4. */
export async function getGa4AccessToken(now: Date): Promise<string> {
  const sa = serviceAccount();
  return getAccessToken(sa, now, SCOPE_GA4);
}
