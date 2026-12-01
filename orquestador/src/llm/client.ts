/**
 * Cliente del gateway LiteLLM de Alegra.
 *
 * Reglas que este módulo hace cumplir:
 *  - El código pide un ALIAS (`editorial-core`), nunca un modelo real.
 *  - Nada de routing automático entre modelos: el nivel de razonamiento se
 *    registra en la traza, pero no cambia la llamada. Eso llega después de las
 *    evaluaciones, como dice el brief.
 *  - Si el alias no existe en el gateway, falla cerrado con un mensaje claro.
 *    Nunca hay fallback silencioso a otro modelo.
 */

import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { guardedFetch } from '../connectors/guard.ts';

export const DEFAULT_BASE_URL = 'https://alegra-litellm.alegra.com/v1';
export const DEFAULT_ALIAS = 'editorial-core';

export type ReasoningLevel = 'none' | 'low' | 'medium' | 'high' | 'xhigh';

export type LlmConfig = {
  baseUrl: string;
  apiKey: string;
  /** Alias a pedir. Debe existir en el gateway. */
  alias: string;
};

export type LlmRequest = {
  system: string;
  user: string;
  level: ReasoningLevel;
  /** Se pide JSON estricto cuando el caso de uso lo necesita. */
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  /**
   * Para qué se gastó. Solo se usa en el registro de gasto
   * (`data/estado/gasto.log`): sin esto no se puede decir si el dinero se fue
   * en el brief, en el artículo o en las reparaciones, y toda decisión de
   * recorte se vuelve una suposición.
   */
  etiqueta?: string;
};

export type LlmResponse = {
  ok: boolean;
  text: string;
  model?: string;
  /** stop | length | content_filter | … */
  finishReason?: string;
  usage?: { promptTokens: number; completionTokens: number; reasoningTokens?: number };
  latencyMs: number;
  error?: string;
  httpStatus?: number;
};

export class AliasNotFoundError extends Error {
  constructor(alias: string, detail: string) {
    super(`El alias «${alias}» no está disponible en el gateway: ${detail}`);
    this.name = 'AliasNotFoundError';
  }
}

export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  const apiKey = env.LITELLM_API_KEY;
  if (!apiKey) throw new Error('Falta LITELLM_API_KEY (clave del gateway de Alegra).');
  return {
    baseUrl: (env.LITELLM_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, ''),
    apiKey,
    alias: env.EDITORIAL_MODEL_ALIAS ?? DEFAULT_ALIAS,
  };
}

type ChatResponse = {
  model?: string;
  choices?: Array<{
    message?: { content?: string; reasoning_content?: string };
    finish_reason?: string;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
  error?: { message?: string; type?: string; code?: string };
};

/** null = aún no se sabe si el gateway acepta reasoning_effort. */
let soportaRazonamiento: boolean | null = null;

export async function complete(cfg: LlmConfig, req: LlmRequest): Promise<LlmResponse> {
  const started = Date.now();
  // Sin límite de tiempo, una respuesta que nunca llega deja la corrida
  // colgada para siempre: el proceso queda vivo, no escribe nada y no avisa.
  // Con esto se convierte en un fallo explícito y reintentable.
  const timeoutMs = Number(process.env.EDITORIAL_LLM_TIMEOUT_MS ?? '480000');
  const control = new AbortController();
  const alarma = setTimeout(() => control.abort(), timeoutMs);

  const body: Record<string, unknown> = {
    model: cfg.alias,
    messages: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    temperature: req.temperature ?? 0.2,
  };
  if (req.maxTokens) body.max_tokens = req.maxTokens;
  if (req.json) body.response_format = { type: 'json_object' };

  const enviar = async (conRazonamiento: boolean): Promise<Response> => {
    const cuerpo = { ...body };
    if (conRazonamiento && req.level) {
      // "none" apaga el razonamiento: medido en el gateway, 0 tokens de
      // pensamiento frente a ~6.500 con el parámetro por defecto.
      cuerpo.reasoning_effort = req.level === 'xhigh' ? 'high' : req.level;
      if (req.level === 'none') cuerpo.thinking = { type: 'disabled' };
    }
    return guardedFetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: control.signal,
    });
  };

  let res: Response;
  let text: string;
  try {
    res = await enviar(soportaRazonamiento !== false);
    text = await res.text();
    // Si el gateway no conoce reasoning_effort responde 400. Se reintenta una
    // sola vez sin el parámetro y se recuerda para el resto del proceso.
    if (!res.ok && soportaRazonamiento === null && (res.status === 400 || res.status === 422) && /reasoning/i.test(text)) {
      soportaRazonamiento = false;
      res = await enviar(false);
      text = await res.text();
    } else if (res.ok && req.level) {
      soportaRazonamiento = true;
    }
  } catch (err) {
    clearTimeout(alarma);
    const abortado = (err as Error).name === 'AbortError' || /aborted/i.test((err as Error).message);
    return {
      ok: false,
      text: '',
      latencyMs: Date.now() - started,
      error: abortado
        ? `el modelo no respondió en ${Math.round(timeoutMs / 1000)} s (timeout). Sube EDITORIAL_LLM_TIMEOUT_MS o baja max_tokens.`
        : `no se pudo contactar al gateway: ${(err as Error).message}`,
    };
  }
  clearTimeout(alarma);

  const latencyMs = Date.now() - started;

  // Un 5xx del gateway no es culpa del prompt: se reintenta sin gastar tokens.
  // Antes se devolvía la página HTML de error como si fuera el motivo.
  let reintentosRed = 0;
  while (!res.ok && res.status >= 500 && reintentosRed < 3) {
    reintentosRed += 1;
    const espera = 15000 * reintentosRed;
    console.log(`  gateway ${res.status}: se reintenta en ${espera / 1000} s`);
    await new Promise((r) => setTimeout(r, espera));
    res = await enviar(soportaRazonamiento !== false);
    text = await res.text();
  }

  if (!res.ok && res.status >= 500) {
    return {
      ok: false,
      text: '',
      latencyMs: Date.now() - started,
      error: `el gateway no respondió (HTTP ${res.status}) tras ${reintentosRed} reintento(s). No es un fallo del artículo: vuelve a intentarlo.`,
      httpStatus: res.status,
    };
  }

  // El alias inexistente solo se diagnostica cuando la petición falló. Mirar el
  // cuerpo de una respuesta 200 hacía que un artículo que mencionara «model not
  // found» se confundiera con un alias ausente.
  if (!res.ok && (res.status === 404 || /model[\s\S]{0,80}not found|invalid model/i.test(text))) {
    throw new AliasNotFoundError(cfg.alias, text.slice(0, 200));
  }

  if (!res.ok) {
    return { ok: false, text: '', latencyMs, error: text.slice(0, 400), httpStatus: res.status };
  }

  let json: ChatResponse;
  try {
    json = JSON.parse(text) as ChatResponse;
  } catch {
    return { ok: false, text: '', latencyMs, error: 'respuesta no JSON', httpStatus: res.status };
  }

  if (json.error) {
    return { ok: false, text: '', latencyMs, error: json.error.message ?? 'error del gateway', httpStatus: res.status };
  }

  const choice = json.choices?.[0];
  const content = choice?.message?.content ?? '';

  // Un alias con razonamiento puede gastar todo el presupuesto pensando y
  // devolver `content` vacío con finish_reason=length. Eso no es "el modelo no
  // supo responder": es presupuesto insuficiente, y hay que decirlo así.
  if (content.trim() === '' && choice?.finish_reason === 'length') {
    return {
      ok: false,
      text: '',
      model: json.model,
      latencyMs,
      error: `se agotó el presupuesto de tokens antes de escribir la respuesta (razonamiento consumió ${json.usage?.completion_tokens_details?.reasoning_tokens ?? '?'} tokens). Sube maxTokens.`,
      httpStatus: res.status,
    };
  }

  const respuesta: LlmResponse = {
    ok: true,
    text: content,
    model: json.model,
    ...(choice?.finish_reason ? { finishReason: choice.finish_reason } : {}),
    usage: {
      promptTokens: json.usage?.prompt_tokens ?? 0,
      completionTokens: json.usage?.completion_tokens ?? 0,
      ...(json.usage?.completion_tokens_details?.reasoning_tokens !== undefined
        ? { reasoningTokens: json.usage.completion_tokens_details.reasoning_tokens }
        : {}),
    },
    latencyMs,
  };
  anotarGasto(cfg, req, respuesta);
  return respuesta;
}

/**
 * Registro de gasto por llamada, en una línea JSON.
 *
 * `EDITORIAL_GASTO_LOG` lo activa (el ciclo lo apunta a `data/estado/gasto.log`).
 * Con la etiqueta de cada llamada se puede responder «¿en qué se fue el dinero?»
 * sin abrir la factura del gateway: brief, artículo, reparaciones, radar,
 * títulos, herramienta. Sin esto, cualquier recorte es una suposición.
 */
export function anotarGasto(cfg: LlmConfig, req: LlmRequest, res: LlmResponse): void {
  const ruta = (process.env.EDITORIAL_GASTO_LOG ?? '').trim();
  if (!ruta) return;
  try {
    mkdirSync(dirname(ruta), { recursive: true });
    appendFileSync(
      ruta,
      `${JSON.stringify({
        cuando: new Date().toISOString(),
        alias: cfg.alias,
        etiqueta: req.etiqueta ?? 'sin-etiqueta',
        razonamiento_pedido: req.level,
        entrada: res.usage?.promptTokens ?? 0,
        salida: res.usage?.completionTokens ?? 0,
        razonamiento: res.usage?.reasoningTokens ?? 0,
        ok: res.ok,
        finish: res.finishReason ?? null,
      })}\n`,
      'utf8',
    );
  } catch {
    /* el registro nunca tumba una llamada */
  }
}

/** Alias disponibles en el gateway. Útil para fallar con un mensaje útil. */
export async function listAliases(cfg: LlmConfig): Promise<string[]> {
  const res = await fetch(`${cfg.baseUrl}/models`, {
    headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const json = (await res.json()) as { data?: Array<{ id?: string }> };
  return (json.data ?? []).map((m) => m.id).filter((x): x is string => typeof x === 'string');
}
