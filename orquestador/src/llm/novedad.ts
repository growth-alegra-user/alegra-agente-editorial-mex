/**
 * ¿Una novedad oficial deja mal un dato ya publicado?
 *
 * Llamada corta y cerrada: no redacta, no investiga y no elige páginas fuera de
 * la lista que recibe. Si no hay contradicción clara, responde `pagina: null`.
 * El resultado solo se usa como `override` cuando el dato aparece en la novedad
 * (lo verifica `novedades.ts`, no el modelo).
 */

import { complete, type LlmConfig } from './client.ts';
import type { Novedad, PaginaCandidata, RespuestaNovedad } from '../jobs/novedades.ts';

const SISTEMA = `Eres el editor de exactitud de un blog fiscal (Inteligencia Empresarial de Alegra).
Recibes UNA novedad oficial y hasta tres páginas del blog con sus encabezados y primeros párrafos.

Tu única tarea: decidir si la novedad CAMBIA o CONTRADICE un dato concreto de alguna página
(cifra, plazo, requisito, trámite, tasa, formato, dependencia).

Reglas:
- Si la novedad no contradice nada, o solo habla de otro tema, responde {"pagina": null}.
- Solo puedes elegir una URL de la lista. No inventes páginas ni datos.
- "dato" debe ser una cita breve y literal de la novedad (la cifra o el cambio).
- "cambio" debe decir qué frase del artículo hay que corregir, no el artículo entero.
- "confianza" es "alta" solo si la novedad es una norma/comunicado oficial y el artículo
  afirma algo distinto. Notas de servicios, oficinas móviles o eventos no son contradicción.

Devuelve SOLO este JSON:
{"pagina": "url de la lista o null", "dato": "cita literal", "cambio": "frase a corregir", "confianza": "alta|media|baja", "motivo": "una línea"}`;

const recortar = (t: string, max: number): string => (t.length <= max ? t : `${t.slice(0, max)}…`);

const usuario = (novedad: Novedad, paginas: PaginaCandidata[]): string =>
  [
    `NOVEDAD (${novedad.fuente}, ${novedad.fecha ?? 'sin fecha'})`,
    `Título: ${novedad.titulo}`,
    novedad.resumen ? `Resumen: ${novedad.resumen}` : '',
    `URL: ${novedad.url}`,
    '',
    'PÁGINAS DEL BLOG:',
    ...paginas.map(
      (p, i) =>
        `--- ${i + 1}. ${p.url}\nTítulo/keyword: ${p.titulo}\nExtracto:\n${recortar(p.extracto, 1800)}`,
    ),
  ]
    .filter(Boolean)
    .join('\n');

const parsear = (texto: string): Record<string, unknown> | null => {
  const limpio = texto
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  const desde = limpio.indexOf('{');
  const hasta = limpio.lastIndexOf('}');
  if (desde < 0 || hasta <= desde) return null;
  try {
    return JSON.parse(limpio.slice(desde, hasta + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
};

export async function evaluarNovedad(
  llm: LlmConfig,
  novedad: Novedad,
  paginas: PaginaCandidata[],
): Promise<RespuestaNovedad> {
  const r = await complete(llm, {
    system: SISTEMA,
    user: usuario(novedad, paginas),
    level: 'none',
    json: true,
    temperature: 0,
    maxTokens: 700,
  });
  if (!r.ok) {
    return { ok: false, pagina: null, dato: '', cambio: '', confianza: 'baja', error: r.error };
  }
  const j = parsear(r.text);
  if (!j) {
    return {
      ok: false,
      pagina: null,
      dato: '',
      cambio: '',
      confianza: 'baja',
      error: `respuesta no JSON: ${r.text.slice(0, 120)}`,
      usage: r.usage,
    };
  }
  const conf = String(j.confianza ?? 'baja').toLowerCase();
  const confianza: RespuestaNovedad['confianza'] =
    conf === 'alta' ? 'alta' : conf === 'media' ? 'media' : 'baja';
  const pagina = typeof j.pagina === 'string' && j.pagina.trim() !== '' && j.pagina !== 'null' ? j.pagina.trim() : null;
  return {
    ok: true,
    pagina,
    dato: typeof j.dato === 'string' ? j.dato.trim() : '',
    cambio: typeof j.cambio === 'string' ? j.cambio.trim() : '',
    confianza,
    motivo: typeof j.motivo === 'string' ? j.motivo : undefined,
    usage: r.usage,
  };
}
