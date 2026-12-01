/**
 * Respuesta rápida del formato visual de IE (guía 5.1).
 *
 * Va después de la introducción y antes del índice. Responde la consulta
 * principal en 40-80 palabras para SEO, AEO y lectura inmediata.
 *
 * Se redacta SOLO con lo que dice el artículo: si la respuesta usa palabras que
 * no están en el texto, se rechaza. Un bloque que responde de memoria es peor
 * que no tenerlo.
 */

import { complete, type LlmConfig } from './client.ts';
import { extractJson } from './brief.ts';
import { cubreConcepto } from '../drafts/puertas.ts';

export type Uso = { promptTokens: number; completionTokens: number; reasoningTokens?: number };

export type RespuestaRapida = {
  ok: boolean;
  respuesta: string;
  aclaracion: string;
  motivos: string[];
  usage?: Uso;
};

const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%.,$/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const palabras = (t: string): string[] => norm(t).split(' ').filter((w) => w.length > 4);

/** Proporción de palabras significativas de la respuesta que están en el artículo. */
export function coberturaDeTexto(respuesta: string, texto: string): number {
  const propias = [...new Set(palabras(respuesta))];
  if (propias.length === 0) return 0;
  const cuerpo = norm(texto);
  return propias.filter((w) => cuerpo.includes(w)).length / propias.length;
}

const SISTEMA = `Eres editor de contenido fiscal para empresas hispanohablantes.
Devuelves SOLO JSON. No explicas, no saludas, no añades markdown.`;

export function construirPrompt(titulo: string, keyword: string, texto: string): string {
  return `Artículo: «${titulo}»
Consulta principal: «${keyword}»

TEXTO DEL ARTÍCULO (única fuente permitida):
"""
${texto.slice(0, 14_000)}
"""

Escribe la respuesta rápida que abrirá el artículo:
{"respuesta":"respuesta directa a la consulta","aclaracion":"condición o consecuencia práctica, opcional"}

Reglas:
- "respuesta": entre 25 y 55 palabras. Contesta la consulta sin rodeos y sin remitir al resto del artículo.
- "aclaracion": una frase de 10 a 30 palabras con la condición, el plazo o la excepción que cambia la decisión. Si no hay, devuelve "".
- Usa SOLO información del texto. Nada de datos nuevos, cifras nuevas ni plazos que no aparezcan arriba.
- Nombra la consulta principal de forma natural, sin repetirla dos veces.
- Sin "en este artículo", sin "como hemos visto", sin promesas comerciales.`;
}

export async function generarRespuestaRapida(
  cfg: LlmConfig,
  titulo: string,
  keyword: string,
  texto: string,
): Promise<RespuestaRapida> {
  const llm = await complete(cfg, {
    system: SISTEMA,
    user: construirPrompt(titulo, keyword, texto),
    // Igual que la ficha: componer dos frases con material dado no necesita razonar.
    level: 'none',
    json: true,
    temperature: 0.2,
    etiqueta: 'respuesta',
    maxTokens: 3000,
  });
  if (!llm.ok) return { ok: false, respuesta: '', aclaracion: '', motivos: [llm.error ?? 'sin respuesta del modelo'] };

  const parsed = extractJson(llm.text);
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, respuesta: '', aclaracion: '', motivos: ['la respuesta no es JSON'] };
  }
  const o = parsed as Record<string, unknown>;
  const respuesta = typeof o.respuesta === 'string' ? o.respuesta.trim() : '';
  const aclaracion = typeof o.aclaracion === 'string' ? o.aclaracion.trim() : '';

  const motivos: string[] = [];
  const nPalabras = respuesta.split(/\s+/).filter(Boolean).length;
  if (!respuesta) motivos.push('la respuesta está vacía');
  else if (nPalabras < 25) motivos.push(`la respuesta tiene ${nPalabras} palabras: la guía pide 25-55`);
  else if (nPalabras > 60) motivos.push(`la respuesta tiene ${nPalabras} palabras: se recorta cerca de 55`);

  if (keyword && respuesta && !cubreConcepto(respuesta, keyword)) {
    motivos.push(`la respuesta no nombra la consulta «${keyword}»`);
  }

  const cobertura = coberturaDeTexto(`${respuesta} ${aclaracion}`, texto);
  if (cobertura < 0.7) {
    motivos.push(`solo el ${Math.round(cobertura * 100)} % de sus palabras están en el artículo: puede estar inventando`);
  }

  return { ok: motivos.length === 0, respuesta, aclaracion, motivos, ...(llm.usage ? { usage: llm.usage } : {}) };
}

/**
 * Inserta la respuesta rápida justo antes del primer H2: después de la
 * introducción, que es donde la guía la coloca.
 */
export function insertarRespuestaRapida(html: string, bloque: string): string {
  const primerH2 = html.search(/<h2\b/i);
  if (primerH2 < 0) return `${bloque}\n\n${html}`;
  const antes = html.slice(0, primerH2).replace(/\s+$/, '');
  return `${antes}\n\n${bloque}\n\n${html.slice(primerH2)}`;
}
