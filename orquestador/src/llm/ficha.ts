/**
 * Ficha de datos clave para artículos que no la tienen.
 *
 * El formato nuevo abre con un bloque «Dato clave» de tres o cuatro cifras. Los
 * artículos viejos no lo tienen: son prosa con algún H2. Esto extrae esas cifras
 * DEL PROPIO TEXTO —no puede inventar— y propone dónde insertarlas.
 *
 * Escribir en producción no lo decide este módulo: devuelve la propuesta.
 */

import { complete, type LlmConfig } from './client.ts';
import { renderComponent } from '../drafts/html.ts';
import { extractJson } from './brief.ts';

export type DatoClave = { value: string; label: string; tone?: 'aqua' | 'azul' | 'amarillo' };

export type PropuestaFicha = {
  ok: boolean;
  items: DatoClave[];
  usage?: { promptTokens: number; completionTokens: number; reasoningTokens?: number };
  /** Valores que el modelo devolvió y no aparecen en el texto: se descartan. */
  descartados: string[];
  error?: string;
};

const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%.,/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** ¿La cifra existe en el artículo? Sin esto la ficha sería invención. */
export function valorEnTexto(valor: string, texto: string): boolean {
  const v = norm(valor);
  if (v.length < 2) return false;
  return norm(texto).includes(v);
}

const SISTEMA = `Eres editor de contenido fiscal para empresas hispanohablantes.
Devuelves SOLO JSON. No explicas, no saludas, no añades markdown.`;

/** Prompt cerrado: tres o cuatro datos, cada uno copiado del texto. */
export function construirPrompt(titulo: string, texto: string): string {
  return `Artículo: «${titulo}»

TEXTO (es la única fuente permitida):
"""
${texto.slice(0, 12_000)}
"""

Devuelve una ficha de datos clave para abrir el artículo:
{"items":[{"value":"cifra o dato corto","label":"qué es, en 2-5 palabras","tone":"aqua|azul|amarillo"}]}

Reglas:
- Entre 3 y 4 items. Ni uno más.
- El campo "value" se COPIA del texto: una cifra, un porcentaje, un plazo, un monto o un número de formulario. Si no está literalmente en el texto, no lo pongas.
- "label" explica ese dato en 2 a 5 palabras, sin repetir la cifra.
- Nada de datos nuevos, nada de estimaciones, nada de "según la ley" genérico.`;
}

export async function generarFicha(cfg: LlmConfig, titulo: string, texto: string): Promise<PropuestaFicha> {
  const llm = await complete(cfg, {
    system: SISTEMA,
    user: construirPrompt(titulo, texto),
    // Extraer cifras de un texto no necesita razonamiento: con 'low' el modelo se
    // gastó el presupuesto pensando y devolvió la respuesta vacía.
    level: 'none',
    json: true,
    temperature: 0.1,
    // 4.000 y no 1.200: el modelo se gastó 1.200 en razonar y no llegó a escribir
    // el JSON, así que la propuesta salía vacía sin motivo aparente.
    etiqueta: 'ficha',
    maxTokens: 4000,
  });
  if (!llm.ok) return { ok: false, items: [], descartados: [], error: llm.error };

  const parsed = extractJson(llm.text);
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, items: [], descartados: [], error: 'la respuesta no es JSON' };
  }
  const crudos = (parsed as { items?: unknown }).items;
  const items: DatoClave[] = [];
  const descartados: string[] = [];

  for (const it of Array.isArray(crudos) ? crudos : []) {
    if (typeof it !== 'object' || it === null) continue;
    const o = it as Record<string, unknown>;
    const value = typeof o.value === 'string' ? o.value.trim() : '';
    const label = typeof o.label === 'string' ? o.label.trim() : '';
    if (!value || !label) continue;
    // La guía pide unidades completas (MXN, %, días, horas). Un número suelto
    // como «612» es un código, no una cifra que el lector pueda interpretar.
    if (/^\d{1,4}$/.test(value)) {
      descartados.push(`${value} (sin unidad)`);
      continue;
    }
    // Secuencias de ceros o unos son datos de ejemplo (J-00000000-0), no del artículo.
    if (/\d{4,}/.test(value) && /(\d)\1{3,}/.test(value)) {
      descartados.push(`${value} (dato de ejemplo)`);
      continue;
    }
    // Un dato de plantilla no es un dato clave: «NE-000124 · número de nota
    // ejemplo» o «11/06/2026 · fecha del modelo» describen el formulario, no
    // la realidad del lector.
    if (/ejemplo|muestra|plantilla|del modelo/i.test(label)) {
      descartados.push(`${value} (dato de plantilla)`);
      continue;
    }
    if (!valorEnTexto(value, texto)) {
      descartados.push(value);
      continue;
    }
    const tone = o.tone === 'aqua' || o.tone === 'azul' || o.tone === 'amarillo' ? o.tone : undefined;
    items.push({ value, label, ...(tone ? { tone } : {}) });
    if (items.length === 4) break;
  }

  // La guía admite de 2 a 4 datos: con dos tarjetas el bloque ya tiene sentido.
  return {
    ok: items.length >= 2,
    items,
    descartados,
    ...(llm.usage ? { usage: llm.usage } : {}),
    ...(items.length < 2 ? { error: 'menos de 2 datos verificables en el texto' } : {}),
  };
}

/**
 * Inserta la ficha después de la introducción y antes del primer H2, que es
 * donde el formato nuevo la coloca. Si el artículo no tiene H2, va al final.
 */
export function insertarFicha(html: string, ficha: { title: string; tag?: string; items: DatoClave[] }): string {
  const bloque = renderComponent({ type: 'ficha', ...ficha });
  const primerH2 = html.search(/<h2\b/i);
  if (primerH2 < 0) return `${html}\n\n${bloque}`;
  const antes = html.slice(0, primerH2).replace(/\s+$/, '');
  const despues = html.slice(primerH2);
  return `${antes}\n\n${bloque}\n\n${despues}`;
}

/** Texto plano del artículo, para que el modelo solo pueda copiar de ahí. */
export function textoPlano(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
