/**
 * Pase de formato de la guía IE dentro del ciclo.
 *
 * Se ejecuta sobre el artículo ya validado y antes de publicarlo: añade la
 * respuesta rápida (5.1) y los datos clave (5.2) —con la cita al pie— usando
 * solo lo que el artículo ya dice.
 *
 * Si algo no cuadra —el HTML se rompe, se pierde texto, la cifra no está— se
 * devuelve el artículo original: publicar sin el formato es mejor que publicar
 * un bloque inventado o un cuerpo roto.
 */

import { datosClave, respuestaRapida } from './componentes-guia.ts';
import { revisarHtml } from './integridad.ts';
import { generarFicha, textoPlano, type DatoClave } from '../llm/ficha.ts';
import { coberturaDeTexto, generarRespuestaRapida, insertarRespuestaRapida } from '../llm/respuesta.ts';
import type { LlmConfig } from '../llm/client.ts';

export type Uso = { entrada: number; salida: number; razonamiento: number; llamadas: number };

/**
 * Tablas al formato de la guía: contenedor con scroll horizontal y `scope` en
 * las celdas de encabezado.
 *
 * El redactor escribe tablas HTML sueltas —sin `scope` ni scroll— y en móvil se
 * salen de la pantalla. Esto es determinista (no llama al modelo) e idempotente:
 * si la tabla ya viene tratada, no la toca.
 */
export function normalizarTablas(html: string): string {
  const yaEnvuelta = (pos: number): boolean => {
    const previo = html.slice(Math.max(0, pos - 600), pos);
    const ultimoFigure = previo.lastIndexOf('<figure');
    if (ultimoFigure < 0) return false;
    const cola = previo.slice(ultimoFigure);
    if (/<\/figure>/i.test(cola)) return false; // esa figure ya se cerró antes de la tabla
    // La figure de Gutenberg (`wp-block-table`) no lleva scroll: no cuenta.
    return /overflow-x/i.test(cola);
  };

  let salida = '';
  let cursor = 0;
  const re = /<table\b[^>]*>[\s\S]*?<\/table>/gi;
  for (const m of html.matchAll(re)) {
    const desde = m.index ?? 0;
    let tabla = m[0];
    salida += html.slice(cursor, desde);

    // 1. `scope` en los encabezados que no lo traen: por defecto encabezan la
    // fila; los del `thead` encabezan la columna y se corrigen después.
    tabla = tabla.replace(/<th\b([^>]*)>/gi, (todo, attrs: string) => (/scope=/i.test(attrs) ? todo : `<th scope="row"${attrs}>`));
    tabla = tabla.replace(/<thead\b[\s\S]*?<\/thead>/gi, (thead) => thead.replace(/scope="row"/gi, 'scope="col"'));

    // 2. Estilo base de la guía si la tabla no lo trae.
    const estiloGuia = 'width:100%;min-width:680px;border-collapse:separate;border-spacing:0;border:1px solid #D9E7E5;border-radius:14px;';
    tabla = tabla.replace(/<table\b([^>]*)>/i, (todo, attrs: string) => {
      if (/min-width:680px/i.test(attrs)) return todo; // ya tratada: idempotente
      if (/style="/i.test(attrs)) {
        return `<table${attrs.replace(/style="([^"]*)"/i, (_s, css: string) => `style="${css.replace(/\s*$/, '')};${estiloGuia}"`)}>`;
      }
      return `<table style="${estiloGuia}"${attrs}>`;
    });

    // 3. Contenedor con scroll, si no lo tiene ya.
    salida += yaEnvuelta(desde) ? tabla : `<figure style="margin:26px 0;overflow-x:auto;">\n${tabla}\n</figure>`;
    cursor = desde + m[0].length;
  }
  salida += html.slice(cursor);
  return salida;
}

export type ResultadoPase = {
  html: string;
  aplicado: string[];
  omitido: string[];
  uso: Uso;
};

const norm = (t: string): string =>
  textoPlano(t)
    .toLowerCase()
    .replace(/[^a-z0-9%.,$/ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * ¿Sigue estando todo el texto original? Se compara por trozos y no por el
 * principio: al insertar un bloque en medio, el inicio del texto cambia de
 * posición aunque no se haya perdido nada.
 */
export function textoConservado(originalHtml: string, nuevoHtml: string): boolean {
  const a = norm(originalHtml).split(' ').filter(Boolean);
  const b = norm(nuevoHtml).split(' ').filter(Boolean);
  if (a.length === 0) return true;
  // Comparación por multiconjunto de palabras: insertar un bloque en medio no
  // cambia el orden del texto, solo le añade palabras. Se descuenta cada una,
  // así que una palabra repetida también tiene que seguir estando.
  const disponibles = new Map<string, number>();
  for (const w of b) disponibles.set(w, (disponibles.get(w) ?? 0) + 1);
  for (const w of a) {
    const n = disponibles.get(w) ?? 0;
    if (n === 0) return false;
    disponibles.set(w, n - 1);
  }
  return true;
}

/** 5.2: después del primer H2 y de su primer párrafo. */
export function insertarDatosClave(html: string, bloque: string): string {
  const h2 = html.search(/<h2\b/i);
  if (h2 < 0) return `${html}\n\n${bloque}`;
  const cierre = html.indexOf('</p>', h2);
  const corte = cierre >= 0 ? cierre + 4 : html.indexOf('>', h2) + 1;
  return `${html.slice(0, corte)}\n\n${bloque}\n\n${html.slice(corte)}`;
}

export async function aplicarFormatoGuia(o: {
  html: string;
  titulo: string;
  keyword: string;
  fuente?: { nombre: string; url: string; fecha: string };
  llm?: LlmConfig;
  /** Inyectables para las pruebas: evitan cualquier llamada al modelo. */
  ficha?: (titulo: string, texto: string) => Promise<{ ok: boolean; items: DatoClave[]; usage?: unknown }>;
  respuesta?: (
    titulo: string,
    keyword: string,
    texto: string,
  ) => Promise<{ ok: boolean; respuesta: string; aclaracion: string; motivos?: string[]; usage?: unknown }>;
}): Promise<ResultadoPase> {
  const aplicado: string[] = [];
  const omitido: string[] = [];
  const uso: Uso = { entrada: 0, salida: 0, razonamiento: 0, llamadas: 0 };

  const sumar = (u: unknown): void => {
    const x = u as { promptTokens?: number; completionTokens?: number; reasoningTokens?: number } | undefined;
    if (!x) return;
    uso.entrada += x.promptTokens ?? 0;
    uso.salida += x.completionTokens ?? 0;
    uso.razonamiento += x.reasoningTokens ?? 0;
    uso.llamadas += 1;
  };

  const texto = textoPlano(o.html);
  const original = norm(o.html);
  let html = o.html;

  // ── Respuesta rápida ───────────────────────────────────────────────────────
  if (/aria-label="Respuesta rápida"/i.test(html)) {
    omitido.push('la respuesta rápida ya estaba');
  } else {
    const generar =
      o.respuesta ??
      ((t: string, k: string, x: string) => generarRespuestaRapida(o.llm as LlmConfig, t, k, x));
    const rr = await generar(o.titulo, o.keyword, texto);
    sumar(rr.usage);
    if (!rr.ok) {
      omitido.push(`respuesta rápida: ${(rr.motivos ?? ['no pasó las comprobaciones']).join(' · ')}`);
    } else if (coberturaDeTexto(`${rr.respuesta} ${rr.aclaracion}`, texto) < 0.7) {
      omitido.push('respuesta rápida: usa palabras que el artículo no dice');
    } else {
      html = insertarRespuestaRapida(html, respuestaRapida(rr.respuesta, rr.aclaracion));
      aplicado.push('respuesta rápida');
    }
  }

  // ── Datos clave ────────────────────────────────────────────────────────────
  if (/aria-labelledby="datos-clave-titulo"/i.test(html)) {
    omitido.push('los datos clave ya estaban');
  } else {
    const generar = o.ficha ?? ((t: string, x: string) => generarFicha(o.llm as LlmConfig, t, x));
    const f = await generar(o.titulo, texto);
    sumar(f.usage);
    if (!f.ok || f.items.length < 2) {
      omitido.push('datos clave: no hay dos cifras verificables en el artículo');
    } else {
      html = insertarDatosClave(html, datosClave(f.items, o.fuente ? { fuente: o.fuente } : {}));
      aplicado.push('datos clave');
    }
  }

  // ── Tablas al formato de la guía (determinista, no cuesta modelo) ──────────
  const conTablas = normalizarTablas(html);
  if (conTablas !== html) {
    html = conTablas;
    aplicado.push('tablas');
  }

  // ── Compuerta final: si algo se rompió, se devuelve el original ────────────
  if (aplicado.length === 0) return { html: o.html, aplicado, omitido, uso };

  const antes = revisarHtml(o.html).problemas;
  const despues = revisarHtml(html).problemas.filter((p) => !antes.includes(p));
  const conserva = textoConservado(o.html, html);

  if (despues.length > 0 || !conserva) {
    return {
      html: o.html,
      aplicado: [],
      omitido: [...omitido, `se descartó el formato: ${despues.join(' · ') || 'se perdía texto'}`],
      uso,
    };
  }

  return { html, aplicado, omitido, uso };
}
