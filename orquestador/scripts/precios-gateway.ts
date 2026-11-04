import { loadEnv } from '../src/auth.ts';
loadEnv();
/** Precios del gateway por alias: tokens de entrada y salida. */
const base = (process.env.LITELLM_BASE_URL ?? 'https://alegra-litellm.alegra.com/v1').replace(/\/v1\/?$/, '');
const key = process.env.LITELLM_API_KEY ?? '';

const res = await fetch(`${base}/model/info`, { headers: { Authorization: `Bearer ${key}` } });
const texto = await res.text();
if (!res.ok) {
  console.log(`HTTP ${res.status}: ${texto.slice(0, 200)}`);
  process.exit(1);
}
const j = JSON.parse(texto) as { data?: Array<Record<string, unknown>> };
for (const m of j.data ?? []) {
  const nombre = String(m.model_name ?? '');
  const info = (m.model_info ?? {}) as Record<string, unknown>;
  const params = (m.litellm_params ?? {}) as Record<string, unknown>;
  if (!/alegra|deepseek|claude|gpt/i.test(nombre)) continue;
  const en = info.input_cost_per_token ?? params.input_cost_per_token ?? '?';
  const sa = info.output_cost_per_token ?? params.output_cost_per_token ?? '?';
  console.log(`${nombre.padEnd(32)} entrada ${String(en).padEnd(14)} salida ${String(sa).padEnd(14)} modelo: ${String(params.model ?? '')}`);
}
