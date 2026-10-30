/**
 * Funnel y mezcla editorial.
 *
 * Regla del equipo: el contenido de Inteligencia Empresarial se reparte en
 * 40 % TOFU, 40 % MOFU y 20 % de lead magnets. Sin este control el agente
 * produce doce artículos de cabecera seguidos: tráfico sin conversión.
 *
 * La clasificación es determinista, a partir de la consulta. El modelo también
 * declara su funnel, pero sirve para comparar: si no coincide, se avisa.
 *
 * Audiencia: SIEMPRE el empresario que decide (dueño, CEO, socio), nunca el
 * contador ni el operador de pyme. Los temas pueden coincidir con Siempre Al Día;
 * el ángulo no.
 */

export type Funnel = 'TOFU' | 'MOFU' | 'BOFU';
export type MixBucket = 'tofu' | 'mofu' | 'leadmagnet';

export const MIX_TARGET: Record<MixBucket, number> = { tofu: 0.4, mofu: 0.4, leadmagnet: 0.2 };

const SENALES_TOFU = [
  'que es', 'qué es', 'como funciona', 'cómo funciona', 'guia', 'guía', 'todo lo que',
  'tipos de', 'importancia', 'para que sirve', 'para qué sirve', 'que significa',
];
const SENALES_MOFU = [
  'como', 'cómo', 'paso a paso', 'calcular', 'calculadora', 'ejemplo', 'requisitos',
  'cuando', 'cuándo', 'donde', 'dónde', 'sacar', 'obtener', 'descargar', 'tramite', 'trámite',
];
const SENALES_BOFU = [
  'mejor', 'mejores', 'vs', 'versus', 'comparativa', 'precio', 'cuanto cuesta', 'cuánto cuesta',
  'contratar', 'probar', 'demo', 'alternativa', 'recomendaciones', 'cual elegir', 'cuál elegir',
];

function normalizar(t: string): string {
  return t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Funnel a partir de la consulta. Es una estimación, no una certeza. */
export function classifyFunnel(query: string): { funnel: Funnel; reasons: string[] } {
  const q = normalizar(query);
  const hit = (lista: string[]): string[] => lista.filter((s) => q.includes(normalizar(s)));

  const bofu = hit(SENALES_BOFU);
  if (bofu.length > 0) return { funnel: 'BOFU', reasons: [`la consulta contiene ${bofu.map((s) => `«${s}»`).join(', ')}`] };

  const mofu = hit(SENALES_MOFU);
  if (mofu.length > 0) return { funnel: 'MOFU', reasons: [`la consulta pide un procedimiento (${mofu.map((s) => `«${s}»`).join(', ')})`] };

  const tofu = hit(SENALES_TOFU);
  if (tofu.length > 0) return { funnel: 'TOFU', reasons: [`la consulta busca entender el tema (${tofu.map((s) => `«${s}»`).join(', ')})`] };

  return { funnel: 'TOFU', reasons: ['consulta informativa sin señal de compra'] };
}

/** Casilla de la mezcla. El lead magnet es la casilla propia del 20 %. */
export function bucketOf(funnel: Funnel, hasRealTool: boolean): MixBucket {
  if (hasRealTool) return 'leadmagnet';
  return funnel === 'BOFU' || funnel === 'MOFU' ? 'mofu' : 'tofu';
}

export type MixActual = Record<MixBucket, { count: number; share: number }>;

/** Distribución real sobre lo ya producido (una entrada por bucket). */
export function currentMix(buckets: MixBucket[]): MixActual {
  const total = buckets.length || 1;
  const count: Record<MixBucket, number> = { tofu: 0, mofu: 0, leadmagnet: 0 };
  for (const b of buckets) count[b] += 1;
  return {
    tofu: { count: count.tofu, share: count.tofu / total },
    mofu: { count: count.mofu, share: count.mofu / total },
    leadmagnet: { count: count.leadmagnet, share: count.leadmagnet / total },
  };
}

/**
 * Qué casilla va corta. Si no hay historial, se devuelven las tres con su
 * objetivo para que la primera corrida arranque equilibrada.
 */
export function mixDeficit(mix: MixActual, minimo = 4): Array<{ bucket: MixBucket; faltan: number }> {
  const total = mix.tofu.count + mix.mofu.count + mix.leadmagnet.count;
  // Sin historial suficiente no hay base para empujar una casilla: empujar la
  // primera de la lista sería inventarse una preferencia.
  if (total < minimo) return [];
  return (Object.keys(MIX_TARGET) as MixBucket[])
    .map((bucket) => ({ bucket, faltan: MIX_TARGET[bucket] - mix[bucket].share }))
    .filter((x) => x.faltan > 0.05)
    .sort((a, b) => b.faltan - a.faltan);
}

/**
 * Ajusta la prioridad de cada oportunidad según la casilla que va corta.
 * Es un empujón, no un veto: una oportunidad muy fuerte sigue ganando.
 */
export function applyMixPriority<T extends { funnel: Funnel; mixedTool: boolean; prioridad: number }>(
  items: T[],
  deficit: Array<{ bucket: MixBucket; faltan: number }>,
): Array<T & { bucket: MixBucket; prioridadAjustada: number }> {
  const empuje = new Map<MixBucket, number>();
  deficit.slice(0, 2).forEach((d, i) => empuje.set(d.bucket, i === 0 ? 0.35 : 0.2));

  return items.map((it) => {
    const bucket = bucketOf(it.funnel, it.mixedTool);
    const f = 1 + (empuje.get(bucket) ?? 0);
    return { ...it, bucket, prioridadAjustada: Math.round(it.prioridad * f) };
  });
}
