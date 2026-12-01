/**
 * Título y meta descripción para una intervención de CTR.
 *
 * Cuando la hipótesis es «el CTR es bajo», el lever es el fragmento que se ve en
 * Google: título y meta. No hace falta reescribir el artículo (y reescribirlo
 * rompe la preservación de tablas y listas). Una llamada corta basta.
 */

import { normalize } from '../drafts/seo.ts';
import { extractJson } from './brief.ts';
import { complete, type LlmConfig, type LlmResponse } from './client.ts';

const SYSTEM = `Eres editor SEO de un blog de gestión y finanzas para pymes.
Reescribes SOLO el título y la meta descripción de una entrada YA PUBLICADA para
subir su CTR en Google, sin prometer nada que el artículo no cumpla.

REGLAS
- El título debe contener la keyword de forma literal y tener entre 40 y 70 caracteres.
- La meta debe contener la keyword de forma literal y tener entre 130 y 165 caracteres.
- Español neutro del país, sin mayúsculas gritonas ni signos de exclamación.
- Concreto y con la consecuencia para el lector (precio, tiempo, riesgo), sin inventar cifras.
- Nada de «clic aquí», «descubre», «sumérgete» ni promesas vacías.
- No cambies el tema ni el enfoque del artículo: solo cómo se presenta en el buscador.

Devuelve EXCLUSIVAMENTE este JSON:
{"title": "…", "metaDescription": "…"}`;

export type EntradaTitulos = {
  /** Consulta que se quiere ganar: es la keyword obligatoria. */
  consulta: string;
  tituloActual: string;
  metaActual?: string;
  /** Primeros cientos de caracteres del artículo, para no inventar el ángulo. */
  fragmento?: string;
  mercado?: string;
};

export type ResultadoTitulos = {
  ok: boolean;
  title?: string;
  metaDescription?: string;
  llm?: LlmResponse;
  error?: string;
  intentos: number;
};

export const TITULO_MIN = 40;
export const TITULO_MAX = 70;
export const META_MIN = 130;
export const META_MAX = 165;

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

/** Las mismas medidas que exige el validador del artículo, para no publicar distinto. */
export function validarTitulos(
  raw: unknown,
  consulta: string,
): { ok: boolean; errores: string[]; title?: string; metaDescription?: string } {
  const errores: string[] = [];
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const title = texto(o.title);
  const metaDescription = texto(o.metaDescription);
  const clave = normalize(consulta);

  if (title.length < TITULO_MIN || title.length > TITULO_MAX) {
    errores.push(`el título debe tener entre ${TITULO_MIN} y ${TITULO_MAX} caracteres (tiene ${title.length})`);
  }
  if (metaDescription.length < META_MIN || metaDescription.length > META_MAX) {
    errores.push(`la meta debe tener entre ${META_MIN} y ${META_MAX} caracteres (tiene ${metaDescription.length})`);
  }
  if (clave !== '' && !normalize(title).includes(clave)) errores.push(`el título no contiene «${consulta}»`);
  if (clave !== '' && !normalize(metaDescription).includes(clave)) errores.push(`la meta no contiene «${consulta}»`);

  return { ok: errores.length === 0, errores, ...(title ? { title } : {}), ...(metaDescription ? { metaDescription } : {}) };
}

function promptUsuario(e: EntradaTitulos): string {
  return [
    `MERCADO: ${e.mercado ?? 'no indicado'}`,
    `KEYWORD OBLIGATORIA: «${e.consulta}»`,
    '',
    `TÍTULO ACTUAL (${e.tituloActual.length} caracteres): ${e.tituloActual}`,
    ...(e.metaActual ? [`META ACTUAL (${e.metaActual.length} caracteres): ${e.metaActual}`] : []),
    ...(e.fragmento ? ['', 'PRIMEROS PÁRRAFOS DEL ARTÍCULO (para no inventar el ángulo):', e.fragmento.slice(0, 900)] : []),
    '',
    'Propón un título y una meta mejores para la misma página.',
  ].join('\n');
}

/**
 * Una llamada, y como mucho una corrección si las medidas no cuadran. Nunca
 * devuelve títulos que no pasen el validador: el llamador puede publicar sin
 * volver a comprobarlos.
 */
export async function generateTitleMeta(
  cfg: LlmConfig,
  e: EntradaTitulos,
  completer: typeof complete = complete,
): Promise<ResultadoTitulos> {
  let user = promptUsuario(e);
  let ultimo: LlmResponse | undefined;
  let errores: string[] = [];

  for (let intento = 1; intento <= 2; intento += 1) {
    // El alias razona antes de escribir: con 1.500 el razonamiento se comió el
    // techo y la respuesta llegó vacía (finish=length). 6.000 cubre pensar y
    // escribir un JSON de dos campos, y el que llama puede usar el alias rápido.
    const res = await completer(cfg, { system: SYSTEM, user, level: 'low', json: true, temperature: 0.4, etiqueta: 'titulos', maxTokens: 6000 });
    ultimo = res;
    if (!res.ok) return { ok: false, error: res.error, llm: res, intentos: intento };

    const parsed = extractJson(res.text);
    if (parsed === null) {
      errores = ['la respuesta no fue JSON'];
      user = `${promptUsuario(e)}\n\nCORRECCIÓN OBLIGATORIA: devuelve solo el objeto JSON {"title","metaDescription"}.`;
      continue;
    }

    const v = validarTitulos(parsed, e.consulta);
    if (v.ok) return { ok: true, title: v.title, metaDescription: v.metaDescription, llm: res, intentos: intento };

    errores = v.errores;
    user = `${promptUsuario(e)}\n\nCORRECCIÓN OBLIGATORIA. La propuesta anterior no sirve:\n- ${v.errores.join('\n- ')}\n\nDevuelve el JSON corregido, respetando las medidas.`;
  }

  return { ok: false, error: errores.join(' | ') || 'no se pudo generar el título y la meta', ...(ultimo ? { llm: ultimo } : {}), intentos: 2 };
}
