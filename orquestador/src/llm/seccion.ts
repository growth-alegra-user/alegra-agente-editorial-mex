/**
 * Redacción de UNA sección para una intervención quirúrgica.
 *
 * El modelo no reescribe el artículo: entrega la estructura de un bloque y el
 * sistema lo compone con los mismos componentes del redactor. Así el coste baja
 * a la cuarta parte y el resto del artículo no puede degradarse.
 */

import { validarSeccion, type SeccionEditada } from '../drafts/editarBloque.ts';
import { extractJson } from './brief.ts';
import { complete, type LlmConfig, type LlmResponse } from './client.ts';

const SYSTEM = `Eres redactor SEO/AEO senior del blog de Inteligencia Empresarial de Alegra.
Escribes UNA sección de un artículo que YA está publicado y que no se reescribe.

REGLAS
- Español neutro del país, tercera persona, frases cortas. Nada de relleno.
- Solo desarrollas la sección pedida: no resumas ni repitas el resto del artículo.
- Cada dato fiscal o legal debe apoyarse en lo que se te entrega; si falta, dilo sin inventar cifras.
- Acentos correctos siempre.
- No escribas HTML: devuelves la estructura y el sistema compone el bloque.
- Puedes usar UN componente como máximo, y solo si aporta: table (comparación real),
  steps (proceso ordenado), cards (2-4 decisiones) o tip (funcionalidad real de Alegra).
- Prohibido prometer descargas, checklists o calculadoras que no existan.

Devuelve EXCLUSIVAMENTE este JSON:
{
  "h2": "encabezado de la sección",
  "paragraphs": ["párrafo 1", "párrafo 2"],
  "component": { "type": "table", "headers": ["Criterio", "Qué comparar"], "rows": [["Precio", "costo por usuario"]] } | null,
  "h3": [{ "text": "subtítulo", "paragraphs": ["párrafo"] }]
}`;

export type EntradaSeccion = {
  consulta: string;
  titulo: string;
  url: string;
  /** 'reemplazar' mantiene el H2 existente salvo que el cambio sea del título. */
  modo: 'reemplazar' | 'agregar';
  anclaActual?: string;
  /** Texto de la sección que se va a reemplazar, para no contradecirla. */
  textoActual?: string;
  /** Qué hay que cambiar y por qué (problema + cambio mínimo de la hipótesis). */
  instruccion: string;
  /** H2 que ya existen: una sección nueva no puede repetir uno. */
  anclasExistentes?: string[];
  pais?: string;
};

export type ResultadoSeccion = {
  ok: boolean;
  seccion?: SeccionEditada;
  llm?: LlmResponse;
  error?: string;
  intentos: number;
};

const TIPOS = new Set(['table', 'steps', 'cards', 'tip']);

function limpiarComponente(v: unknown): SeccionEditada['component'] | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const c = v as Record<string, unknown>;
  const tipo = typeof c.type === 'string' ? c.type : '';
  if (!TIPOS.has(tipo)) return undefined;
  if (tipo === 'table') {
    const headers = Array.isArray(c.headers) ? c.headers.filter((h): h is string => typeof h === 'string') : [];
    const rows = Array.isArray(c.rows) ? c.rows.filter((r): r is string[] => Array.isArray(r) && r.every((x) => typeof x === 'string')) : [];
    if (headers.length < 2 || rows.length < 2) return undefined;
    return { type: 'table', headers, rows };
  }
  if (tipo === 'steps') {
    const items = Array.isArray(c.items) ? c.items.filter((x): x is string => typeof x === 'string') : [];
    if (items.length < 3) return undefined;
    return { type: 'steps', items };
  }
  if (tipo === 'cards') {
    const items = Array.isArray(c.items)
      ? c.items
          .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
          .map((x) => ({ title: String(x.title ?? ''), text: String(x.text ?? '') }))
          .filter((x) => x.title !== '' && x.text !== '')
      : [];
    if (items.length < 2 || items.length > 4) return undefined;
    return { type: 'cards', items };
  }
  const text = typeof c.text === 'string' ? c.text.trim() : '';
  return text === '' ? undefined : { type: 'tip', text };
}

function parsear(raw: unknown): { seccion?: SeccionEditada; errores: string[] } {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const h2 = typeof o.h2 === 'string' ? o.h2.trim() : '';
  const paragraphs = Array.isArray(o.paragraphs) ? o.paragraphs.filter((p): p is string => typeof p === 'string' && p.trim() !== '') : [];
  const h3 = Array.isArray(o.h3)
    ? o.h3
        .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
        .map((x) => ({
          text: typeof x.text === 'string' ? x.text.trim() : '',
          paragraphs: Array.isArray(x.paragraphs) ? x.paragraphs.filter((p): p is string => typeof p === 'string' && p.trim() !== '') : [],
        }))
        .filter((x) => x.text !== '')
    : [];
  const component = limpiarComponente(o.component);
  const seccion: SeccionEditada = { h2, paragraphs, ...(component ? { component } : {}), ...(h3.length > 0 ? { h3 } : {}) };
  return { seccion, errores: [] };
}

function promptUsuario(e: EntradaSeccion): string {
  return [
    `MERCADO: ${e.pais ?? 'no indicado'}`,
    `CONSULTA: «${e.consulta}»`,
    `ARTÍCULO: ${e.titulo}`,
    `URL: ${e.url}`,
    '',
    e.modo === 'agregar'
      ? 'TAREA: añadir una sección NUEVA al final del artículo.'
      : `TAREA: reescribir la sección «${e.anclaActual ?? ''}» conservando su encabezado salvo que el cambio lo pida.`,
    '',
    `QUÉ HAY QUE CAMBIAR: ${e.instruccion}`,
    ...(e.textoActual ? ['', 'SECCIÓN ACTUAL (no la contradigas; mejórala):', e.textoActual.slice(0, 1800)] : []),
    '',
    'Devuelve solo esa sección.',
  ].join('\n');
}

/** Una generación y, como mucho, una corrección si no cumple lo mínimo. */
export async function generateSeccion(
  cfg: LlmConfig,
  e: EntradaSeccion,
  completer: typeof complete = complete,
): Promise<ResultadoSeccion> {
  let user = promptUsuario(e);
  let ultimo: LlmResponse | undefined;
  let errores: string[] = [];

  for (let intento = 1; intento <= 2; intento += 1) {
    const res = await completer(cfg, { system: SYSTEM, user, level: 'low', json: true, temperature: 0.5, etiqueta: 'seccion', maxTokens: 8000 });
    ultimo = res;
    if (!res.ok) return { ok: false, error: res.error, llm: res, intentos: intento };

    const parsed = extractJson(res.text);
    if (parsed === null) {
      errores = ['la respuesta no fue JSON'];
      user = `${promptUsuario(e)}\n\nCORRECCIÓN: devuelve solo el objeto JSON de la sección.`;
      continue;
    }

    const { seccion } = parsear(parsed);
    // Al reemplazar, el H2 actual es legítimo; al añadir, no puede repetirse.
    const problemas = validarSeccion(seccion!, e.modo === 'agregar' ? (e.anclasExistentes ?? []) : []);
    if (problemas.length === 0) return { ok: true, seccion, llm: res, intentos: intento };

    errores = problemas;
    user = `${promptUsuario(e)}\n\nCORRECCIÓN OBLIGATORIA:\n- ${problemas.join('\n- ')}\n\nDevuelve la sección corregida.`;
  }

  return { ok: false, error: errores.join(' | ') || 'no se pudo escribir la sección', ...(ultimo ? { llm: ultimo } : {}), intentos: 2 };
}
