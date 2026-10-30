/**
 * Herramientas y activos del mercado.
 *
 * El agente NO inventa herramientas: solo puede ofrecer las que existen y
 * responden 200, según `config/tools/<mercado>.json`.
 *
 * Cuando un artículo necesita una herramienta que no existe, no se promete: se
 * emite una **alerta de construcción** para que el equipo la desarrolle en
 * Claude. Las herramientas se construyen allí, no aquí.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type MarketTool = {
  id: string;
  name: string;
  url: string;
  what: string;
  verifiedAt?: string;
  verifiedHttp?: number;
  fitFor: string[];
};

export function loadTools(configDir: string, marketId: string): MarketTool[] {
  const path = join(configDir, `${marketId}.json`);
  if (!existsSync(path)) return [];
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as MarketTool[];
  } catch {
    return [];
  }
}

function normalizar(t: string): string {
  return t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Elige la herramienta que mejor encaja con el tema. Devuelve null cuando
 * ninguna sirve: en ese caso hay que construir una.
 */
export function pickTool(tools: MarketTool[], terminos: string[]): MarketTool | null {
  const texto = normalizar(terminos.join(' '));
  let mejor: { tool: MarketTool; hits: number } | null = null;

  for (const t of tools) {
    const hits = t.fitFor.filter((f) => texto.includes(normalizar(f))).length;
    if (hits > 0 && (!mejor || hits > mejor.hits)) mejor = { tool: t, hits };
  }
  return mejor ? mejor.tool : null;
}

export type ToolAlert = {
  path: string;
  markdown: string;
};

/**
 * Deja constancia de que hace falta una herramienta nueva, con lo necesario
 * para construirla sin volver a investigar: uso, datos de entrada, salida y
 * por qué la necesita este artículo.
 */
export function writeToolAlert(o: {
  root: string;
  marketId: string;
  slug: string;
  articleTitle: string;
  idea: { title: string; description: string };
  sourceUrl?: string;
}): ToolAlert {
  const fecha = new Date().toISOString().slice(0, 10);
  const dir = join(o.root, 'data', 'alertas-herramientas');
  mkdirSync(dir, { recursive: true });

  const markdown = [
    `# Herramienta nueva a construir — ${o.marketId.toUpperCase()}`,
    '',
    `**Detectada:** ${fecha}`,
    `**Artículo que la necesita:** ${o.articleTitle}`,
    `**Propuesta del agente:** ${o.idea.title}`,
    '',
    '## Qué debe hacer',
    o.idea.description,
    '',
    '## Por qué no se puede sustituir por una existente',
    'Ninguna herramienta del catálogo del mercado encaja con la intención de esta entrada.',
    '',
    '## Para construirla en Claude',
    '- Entradas que recibe del usuario (campos y unidades).',
    '- Cálculo o lógica exacta, con la fuente oficial del dato.',
    '- Salida que muestra (cifra, tabla o diagnóstico).',
    '- Qué NO debe prometer (nada que no se pueda calcular con datos oficiales).',
    '',
    '## Regla vigente',
    'Hasta que la herramienta exista y responda 200, el artículo no puede prometerla.',
    o.sourceUrl ? `\n**Fuente del tema:** ${o.sourceUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const path = join(dir, `${o.marketId}-${o.slug}-${fecha}.md`);
  writeFileSync(path, markdown, 'utf8');
  return { path, markdown };
}
