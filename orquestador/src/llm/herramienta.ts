/**
 * Propuesta de herramienta (lead magnet) para un tema concreto.
 *
 * Existe porque el brief no siempre corre: una intervención MÍNIMA (solo título y
 * meta) no pasa por el brief, así que la propuesta que vive ahí nunca llegaba al
 * aviso. Aquí se pide aparte, con una llamada corta, y sirve para cualquier ruta.
 *
 * La regla del redactor no cambia: esto es una propuesta para el equipo, no se
 * menciona en el artículo mientras la herramienta no exista.
 */

import type { LlmConfig } from './client.ts';
import { complete } from './client.ts';

const SISTEMA = `Eres editor de contenidos fiscales para pymes de Latinoamérica (blog Inteligencia Empresarial de Alegra).

Recibes un ARTÍCULO que ya existe y su mercado. Tu tarea: proponer UNA herramienta
descargable o interactiva que ese artículo pueda ofrecer al lector.

Reglas:
- Tiene que resolverse con lo que el artículo ya enseña: un cálculo, una verificación
  o una lista de comprobación. Nada de «guía completa» ni «ebook».
- Concreta y corta: 5 a 12 palabras, con nombre propio.
- Si el artículo no admite ninguna herramienta útil, responde {"justifica": false}.
- Usa el identificador fiscal del país: RFC (México), RUC (Panamá), RIF (Venezuela).

Devuelve SOLO este JSON:
{"justifica": true|false, "nombre": "...", "tipo": "calculadora|plantilla|checklist|verificador", "resuelve": "qué hace en una línea", "entradas": "qué datos pide", "salida": "qué devuelve"}`;

export type HerramientaPropuesta = {
  ok: boolean;
  nombre: string;
  tipo: string;
  resuelve: string;
  entradas?: string;
  salida?: string;
  usage?: { promptTokens?: number; completionTokens?: number };
};

export async function proponerHerramienta(
  llm: LlmConfig,
  datos: { titulo: string; consulta: string; mercado: string; extracto?: string },
): Promise<HerramientaPropuesta> {
  const r = await complete(llm, {
    system: SISTEMA,
    user: [
      `MERCADO: ${datos.mercado.toUpperCase()}`,
      `CONSULTA: «${datos.consulta}»`,
      `TÍTULO: ${datos.titulo}`,
      datos.extracto ? `EXTRACTO: ${datos.extracto.slice(0, 900)}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    level: 'none',
    json: true,
    temperature: 0,
    etiqueta: 'herramienta',
    maxTokens: 300,
  });
  if (!r.ok) return { ok: false, nombre: '', tipo: '', resuelve: '', error: r.error } as HerramientaPropuesta & { error?: string };
  const texto = r.text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    return { ok: false, nombre: '', tipo: '', resuelve: '', usage: r.usage };
  }
  const tipo = String(j.tipo ?? 'checklist').toLowerCase();
  return {
    ok: j.justifica === true && String(j.nombre ?? '').trim() !== '',
    nombre: String(j.nombre ?? '').trim().slice(0, 80),
    tipo: ['calculadora', 'plantilla', 'checklist', 'verificador'].includes(tipo) ? tipo : 'checklist',
    resuelve: String(j.resuelve ?? '').trim(),
    ...(j.entradas ? { entradas: String(j.entradas).slice(0, 200) } : {}),
    ...(j.salida ? { salida: String(j.salida).slice(0, 200) } : {}),
    usage: r.usage,
  };
}
