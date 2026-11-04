/**
 * Formato de entrega en Markdown con marcadores.
 *
 * El modelo escribe texto plano con marcas muy simples (## para H2, - para
 * listas, | para tablas) y unos pocos bloques `:::cards`, `:::steps`… para las
 * piezas que Markdown no distingue. Ocupa la tercera parte del JSON, se puede
 * cortar a la mitad sin perder lo escrito y es legible para una persona.
 *
 * El HTML resultante es exactamente el mismo: los marcadores llaman a las mismas
 * funciones de html.ts que usa el camino JSON.
 */

import type { ComponentSpec } from './html.ts';
import type { DraftContent, DraftSection } from './render.ts';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Convierte las marcas de línea (negrita y enlaces) a HTML, escapando el resto. */
export function inline(s: string): string {
  let t = esc(s.trim());
  t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return t;
}

/** Separa la cabecera de datos (`clave: valor` hasta la primera línea `---`). */
export function parseHybrid(texto: string): { meta: Record<string, string>; body: string } | null {
  const limpio = texto.replace(/^\s*```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim();
  const lineas = limpio.split(/\r?\n/);
  const corte = lineas.findIndex((l) => l.trim() === '---');
  if (corte < 1) return null;

  const meta: Record<string, string> = {};
  for (const linea of lineas.slice(0, corte)) {
    const m = /^([A-Za-zÁÉÍÓÚÑáéíóúñ_]+)\s*:\s*(.+)$/.exec(linea.trim());
    if (m && m[1] && m[2]) meta[m[1].toLowerCase()] = m[2].trim();
  }
  const body = lineas.slice(corte + 1).join('\n').trim();
  if (!meta['title'] || body.length < 200) return null;
  return { meta, body };
}

const lista = (v: string | undefined): string[] =>
  (v ?? '')
    .split(/[;,]/)
    .map((x) => x.trim())
    .filter((x) => x.length > 0);

/** Bloques `:::tipo … :::` → componente de diseño. */
const bloque = (tipo: string, lineas: string[]): ComponentSpec | null => {
  const items = lineas.filter((l) => l.trim().length > 0);

  if (tipo === 'cards') {
    return {
      type: 'cards',
      items: items.map((l) => {
        const m = /^[-*]\s*(?:\*\*(.+?)\*\*|(.+?))\s*(?:—|-|:)\s*(.*)$/.exec(l.trim());
        if (m) return { title: (m[1] ?? m[2] ?? '').trim(), text: (m[3] ?? '').trim() };
        return { title: '', text: l.replace(/^[-*]\s*/, '').trim() };
      }).filter((c) => c.text.length > 0),
    };
  }

  if (tipo === 'steps') {
    return {
      type: 'steps',
      items: items.map((l) => l.replace(/^\d+[.)]\s*/, '').replace(/^[-*]\s*/, '').trim()).filter((l) => l.length > 0),
    };
  }

  if (tipo === 'ficha') {
    const parseadas = items.map((l) => l.split('|').map((x) => x.trim()));
    return {
      type: 'ficha',
      title: 'Datos clave',
      items: parseadas
        .filter((p) => p.length >= 2)
        .map((p) => ({ value: p[0]!, label: p[1]!, ...(p[2] ? { tone: p[2] as 'aqua' | 'azul' | 'amarillo' } : {}) })),
    };
  }

  if (tipo === 'tip') return { type: 'tip', text: items.join(' ').trim() };

  if (tipo === 'nota') {
    const p = items.join(' ').split('|').map((x) => x.trim());
    return { type: 'nota', text: p[0] ?? '', sourceUrl: p[1] ?? '', sourceTitle: p[2] ?? 'Fuente oficial' };
  }

  if (tipo === 'resumen') {
    return { type: 'resumen', items: items.map((l) => l.replace(/^[-*]\s*/, '').trim()).filter((l) => l.length > 0) };
  }

  return null;
};

/** Tabla Markdown → componente 'table'. */
const tabla = (lineas: string[]): ComponentSpec | null => {
  const filas = lineas
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'))
    .map((l) => l.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
    .filter((c) => !c.every((x) => /^:?-{2,}:?$/.test(x)));
  if (filas.length < 2) return null;
  return { type: 'table', headers: filas[0]!, rows: filas.slice(1) };
};

type Seccion = DraftSection & { esFaq?: boolean };

/** Convierte el cuerpo Markdown en la estructura que ya usa el renderizador. */
export function markdownToDraft(meta: Record<string, string>, body: string): DraftContent {
  const lineas = body.split(String.fromCharCode(10)).map((l) => l.replace(String.fromCharCode(13), ''));
  const secciones: Seccion[] = [];
  const intro: string[] = [];
  let actual: Seccion | null = null;
  let h3: { text: string; paragraphs: string[] } | null = null;
  let parrafo: string[] = [];
  let resumen: string[] = [];
  let lead: { title: string; description: string; bullets: string[]; ctaText: string } | null = null;
  let ficha: { title: string; items: Array<{ value: string; label: string; tone?: 'aqua' | 'azul' | 'amarillo' }> } | null = null;

  const destino = (): string[] => {
    if (actual === null) return intro;
    if (h3) return h3.paragraphs;
    return actual.paragraphs;
  };
  const cerrarParrafo = (): void => {
    if (parrafo.length === 0) return;
    const texto = parrafo.join(' ').trim();
    parrafo = [];
    if (texto.length > 0) destino().push(inline(texto));
  };

  for (let i = 0; i < lineas.length; i += 1) {
    const l = lineas[i]!.trimEnd();

    // Bloque con marcadores: consume hasta la línea ":::".
    const abre = /^:::\s*([a-z]+)\s*$/.exec(l.trim());
    if (abre) {
      cerrarParrafo();
      const tipo = abre[1]!.toLowerCase();
      const dentro: string[] = [];
      i += 1;
      while (i < lineas.length && lineas[i]!.trim() !== ':::') {
        dentro.push(lineas[i]!);
        i += 1;
      }
      const comp = bloque(tipo, dentro);
      if (tipo === 'leadmagnet') {
        const campos: Record<string, string> = {};
        const bullets: string[] = [];
        for (const l of dentro) {
          const linea = l.trim();
          if (/^[-*]\s+/.test(linea)) bullets.push(linea.replace(/^[-*]\s+/, '').trim());
          else {
            const m = /^([A-Za-zÁÉÍÓÚÑáéíóúñ]+)\s*:\s*(.+)$/.exec(linea);
            if (m && m[1] && m[2]) campos[m[1].toLowerCase()] = m[2].trim();
          }
        }
        lead = {
          title: campos['title'] ?? campos['titulo'] ?? 'Descarga la herramienta',
          description: campos['description'] ?? campos['descripcion'] ?? '',
          bullets,
          ctaText: campos['cta'] ?? campos['ctatext'] ?? 'Descargar',
        };
        continue;
      }
      if (comp?.type === 'resumen') resumen = comp.items;
      else if (comp?.type === 'ficha') {
        if (actual === null) ficha = { title: comp.title, items: comp.items };
        else actual.component = comp;
      } else if (comp && actual !== null) {
        if (!actual.component) actual.component = comp;
        else actual.extra = [...(actual.extra ?? []), comp];
      }
      continue;
    }

    if (/^##\s+/.test(l)) {
      cerrarParrafo();
      h3 = null;
      const h2 = l.replace(/^##\s+/, '').trim();
      actual = { h2, paragraphs: [], esFaq: /preguntas frecuentes|faq/i.test(h2) };
      secciones.push(actual);
      continue;
    }

    if (/^###\s+/.test(l)) {
      cerrarParrafo();
      if (actual === null) continue;
      h3 = { text: l.replace(/^###\s+/, '').trim(), paragraphs: [] };
      actual.h3 = [...(actual.h3 ?? []), h3];
      continue;
    }

    // Tabla: consume todas las filas seguidas.
    if (/^\|/.test(l.trim())) {
      cerrarParrafo();
      const filas: string[] = [];
      while (i < lineas.length && /^\|/.test(lineas[i]!.trim())) {
        filas.push(lineas[i]!);
        i += 1;
      }
      i -= 1;
      const comp = tabla(filas);
      if (comp && actual !== null) {
        if (!actual.component) actual.component = comp;
        else actual.extra = [...(actual.extra ?? []), comp];
      }
      continue;
    }

    // Lista de puntos: se agrupan los ítems seguidos.
    if (/^[-*]\s+/.test(l.trim())) {
      cerrarParrafo();
      const items: string[] = [];
      while (i < lineas.length && /^[-*]\s+/.test(lineas[i]!.trim())) {
        items.push(lineas[i]!.trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      i -= 1;
      destino().push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`);
      continue;
    }

    if (l.trim().length === 0) {
      cerrarParrafo();
      continue;
    }

    parrafo.push(l.trim());
  }
  cerrarParrafo();

  // FAQ: cada H3 dentro de la sección de preguntas es una pregunta.
  const faqs: Array<{ q: string; a: string }> = [];
  const normales: DraftSection[] = [];
  for (const s of secciones) {
    if (s.esFaq) {
      for (const sub of s.h3 ?? []) {
        const respuesta = sub.paragraphs.join(' ').replace(/<[^>]+>/g, '').trim();
        if (sub.text.length > 0 && respuesta.length > 0) faqs.push({ q: sub.text, a: respuesta });
      }
    } else {
      normales.push({
        h2: s.h2,
        paragraphs: s.paragraphs,
        ...(s.component ? { component: s.component } : {}),
        ...(s.extra ? { extra: s.extra } : {}),
        ...(s.h3 ? { h3: s.h3 } : {}),
      });
    }
  }

  const titulo = meta['title'] ?? '';
  const tipo = (meta['articletype'] ?? meta['article_type'] ?? '').toLowerCase();

  return {
    htmlParagraphs: true,
    title: titulo,
    metaDescription: meta['metadescription'] ?? meta['meta_description'] ?? '',
    slug: meta['slug'] ?? '',
    primaryKeyword: meta['primarykeyword'] ?? meta['primary_keyword'] ?? '',
    secondaryKeywords: lista(meta['secondarykeywords'] ?? meta['secondary_keywords']),
    h1: titulo,
    intro: intro.filter((t) => t.length > 0),
    ...(tipo === 'pilar' || tipo === 'satelite' ? { articleType: tipo } : {}),
    ...(meta['funnel'] ? { funnel: meta['funnel'].toUpperCase() as 'TOFU' | 'MOFU' | 'BOFU' } : {}),
    ...(ficha ? { ficha } : {}),
    sections: normales,
    faqs,
    ...(lead ? { leadMagnet: lead } : {}),
    ...(resumen.length > 0 ? { resumen } : {}),
  };
}

/** Instrucciones de formato que se añaden al prompt del artículo. */
export const INSTRUCCIONES_MD = `
FORMATO DE ENTREGA — Markdown con marcadores (ignora el esquema JSON de arriba).

Primero una cabecera de datos, una línea por campo, y después una línea con tres guiones:

title: <45-70 caracteres, con la keyword principal>
metaDescription: <140-160 caracteres>
slug: <keyword principal en minúsculas con guiones>
primaryKeyword: <keyword principal>
secondaryKeywords: <keyword2; keyword3>
articleType: satelite | pilar
funnel: TOFU | MOFU | BOFU
---

Luego el cuerpo. Reglas del cuerpo:

- Un párrafo por línea en blanco. No uses comillas ni llaves para envolver nada.
- "## " para cada H2 (entre 5 y 7). "### " para H3 cuando subdividas.
- Negrita con **texto**. Enlaces internos con [texto](URL) — usa SOLO las URLs internas de la lista.
- Listas con "- " y tablas con | columna | columna |.
- Piezas de diseño con marcadores; cada una se abre y se cierra con una línea de tres dos puntos:

:::cards
- **Título de la tarjeta** — texto de la tarjeta.
:::

:::steps
1. Primer paso.
2. Segundo paso.
:::

:::ficha
33.100 | Búsquedas mensuales | azul
0,06% | CTR de esta página | amarillo
:::

:::tip
Texto del consejo.
:::

:::leadmagnet
title: Nombre de la herramienta
description: Para qué le sirve al empresario.
cta: Descargar la herramienta
- Qué obtiene con ella
- Otro beneficio concreto
:::

Usa el bloque :::leadmagnet SOLO si el brief menciona una herramienta del mercado para este tema; en ese caso es obligatorio. La ficha va una sola vez, antes del primer H2. Cierra con una sección "## Preguntas frecuentes" donde cada pregunta sea "### pregunta" seguida de su respuesta.
`;
