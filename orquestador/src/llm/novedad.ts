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

Tu única tarea: decidir si la novedad CONTRADICE una frase concreta ya publicada (cifra, plazo,
requisito, trámite, tasa, formato o dependencia que hoy está mal).

Reglas:
- Si el artículo no afirma algo que la novedad contradiga, responde {"pagina": null}. Que la noticia
  hable del mismo tema NO es contradicción: tiene que dejar mal una frase que el artículo ya dice.
- Solo puedes elegir una URL de la lista. No inventes páginas ni datos.
- "frase": copia LITERAL de la frase del artículo que quedó incorrecta, tal como aparece en el extracto.
  Si no puedes copiarla literal, la respuesta es pagina: null.
- "dato": la cifra, plazo o requisito nuevo que la contradice, en menos de 200 caracteres y citando
  el texto de la novedad.
- "cambio": qué debe decir esa frase, en una sola línea (no reescribas el artículo).
- "confianza" es "alta" solo si la novedad es una norma/comunicado oficial y la contradicción es directa.

Devuelve SOLO este JSON:
{"pagina": "url de la lista o null", "frase": "cita literal del artículo", "dato": "el dato nuevo", "cambio": "cómo debe quedar la frase", "confianza": "alta|media|baja", "motivo": "una línea"}`;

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
    etiqueta: 'radar',
    maxTokens: 700,
  });
  if (!r.ok) {
    return { ok: false, pagina: null, dato: '', frase: '', cambio: '', confianza: 'baja', error: r.error };
  }
  const j = parsear(r.text);
  if (!j) {
    return {
      ok: false,
      pagina: null,
      dato: '',
      frase: '',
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
    frase: typeof j.frase === 'string' ? j.frase.trim() : typeof j.fraseDelArticulo === 'string' ? j.fraseDelArticulo.trim() : '',
    cambio: typeof j.cambio === 'string' ? j.cambio.trim() : '',
    confianza,
    motivo: typeof j.motivo === 'string' ? j.motivo : undefined,
    usage: r.usage,
  };
}

// ── Propuesta de artículo nuevo (novedad sin cobertura) ─────────────────────

export type PropuestaArticulo = {
  ok: boolean;
  consulta: string;
  titulo: string;
  motivo: string;
  confianza: 'alta' | 'media' | 'baja';
  usage?: { promptTokens?: number; completionTokens?: number; reasoningTokens?: number };
  error?: string;
};

const SISTEMA_ARTICULO = `Eres el editor de un blog fiscal para dueños de negocio (Inteligencia Empresarial de Alegra).
Recibes UNA novedad oficial que NO tiene ninguna página en el blog que la cubra.

Tu tarea: decidir si justifica un artículo nuevo y, si sí, proponer el enfoque.

Reglas:
- Un artículo nuevo se justifica solo si hay un cambio normativo concreto que afecte a una pyme
  (nuevas reglas de facturación, plazos, requisitos, tasas, trámites obligatorios).
- Una nota de servicios, un evento, una oficina móvil o un sorteo NO justifican artículo: confianza "baja".
- "consulta" es la frase que escribiría un dueño de negocio en Google: 3 a 8 palabras, sin
  «artículo», sin «guía», sin la palabra «blog».
- "titulo" es un título de trabajo, concreto y sin promesas vacías.
- "motivo" explica en una línea qué cambió y a quién afecta.

Devuelve SOLO este JSON:
{"justifica": true|false, "consulta": "...", "titulo": "...", "motivo": "...", "confianza": "alta|media|baja"}`;

export async function proponerArticuloNuevo(llm: LlmConfig, novedad: Novedad): Promise<PropuestaArticulo> {
  const r = await complete(llm, {
    system: SISTEMA_ARTICULO,
    user: [
      `NOVEDAD (${novedad.fuente}, ${novedad.fecha ?? 'sin fecha'})`,
      `Título: ${novedad.titulo}`,
      novedad.resumen ? `Resumen: ${novedad.resumen}` : '',
      `URL: ${novedad.url}`,
    ]
      .filter(Boolean)
      .join('\n'),
    level: 'none',
    json: true,
    temperature: 0,
    etiqueta: 'radar-ley',
    maxTokens: 500,
  });
  if (!r.ok) {
    return { ok: false, consulta: '', titulo: '', motivo: '', confianza: 'baja', error: r.error };
  }
  const j = parsear(r.text);
  if (!j) {
    return { ok: false, consulta: '', titulo: '', motivo: '', confianza: 'baja', error: 'respuesta no JSON', usage: r.usage };
  }
  const conf = String(j.confianza ?? 'baja').toLowerCase();
  const confianza: PropuestaArticulo['confianza'] = conf === 'alta' ? 'alta' : conf === 'media' ? 'media' : 'baja';
  return {
    ok: j.justifica === true,
    consulta: typeof j.consulta === 'string' ? j.consulta.trim() : '',
    titulo: typeof j.titulo === 'string' ? j.titulo.trim() : '',
    motivo: typeof j.motivo === 'string' ? j.motivo.trim() : '',
    confianza,
    usage: r.usage,
  };
}
