/**
 * Mide cuánto razona el alias con distintas configuraciones.
 * Peticiones mínimas, sin coste apreciable. Uso: node scripts/medir-razonamiento.ts
 */
import { loadEnv } from '../src/auth.ts';

loadEnv();

const base = (process.env.LITELLM_BASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.LITELLM_API_KEY ?? '';
const alias = process.env.EDITORIAL_MODEL_ALIAS ?? 'alegra-balanced';

type Prueba = { nombre: string; extra: Record<string, unknown> };

const pruebas: Prueba[] = [
  { nombre: 'sin parámetro', extra: {} },
  { nombre: 'reasoning_effort=low', extra: { reasoning_effort: 'low' } },
  { nombre: 'reasoning_effort=minimal', extra: { reasoning_effort: 'minimal' } },
  { nombre: 'reasoning_effort=none', extra: { reasoning_effort: 'none' } },
  { nombre: 'thinking disabled', extra: { thinking: { type: 'disabled' } } },
  { nombre: 'enable_thinking=false', extra: { enable_thinking: false } },
];

const prompt = 'Devuelve exactamente este JSON: {"ok":true}';

for (const p of pruebas) {
  const t0 = Date.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: alias,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 300,
      ...p.extra,
    }),
  });
  const texto = await res.text();
  const ms = Date.now() - t0;
  if (!res.ok) {
    console.log(`${p.nombre.padEnd(24)} → HTTP ${res.status} · ${texto.slice(0, 90).replace(/\s+/g, ' ')}`);
    continue;
  }
  const j = JSON.parse(texto) as {
    usage?: { completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
    choices?: Array<{ message?: { content?: string } }>;
  };
  const razon = j.usage?.completion_tokens_details?.reasoning_tokens;
  const salida = j.usage?.completion_tokens ?? 0;
  console.log(
    `${p.nombre.padEnd(24)} → razonamiento ${String(razon ?? '—').padStart(5)} · salida ${String(salida).padStart(4)} · ${ms} ms · texto «${(j.choices?.[0]?.message?.content ?? '').slice(0, 30)}»`,
  );
}
