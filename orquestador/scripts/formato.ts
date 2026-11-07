/**
 * Propuesta de formato para un artículo publicado: qué ficha de datos clave le
 * corresponde y cómo quedaría el HTML. Solo escribe un archivo de propuesta.
 *
 *   node scripts/formato.ts --market=mx --url=opinion-de-cumplimiento-de-obligaciones-fiscales
 */
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadEnv, ROOT } from '../src/auth.ts';
import { llmConfigFromEnv } from '../src/llm/client.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor } from '../src/connectors/wordpress.ts';
import { fetchLivePost } from '../src/drafts/intervene.ts';
import { diagnosticarFormato, resumenFormato } from '../src/drafts/formato.ts';
import { generarFicha, insertarFicha, textoPlano } from '../src/llm/ficha.ts';

loadEnv();

const arg = (nombre: string): string | undefined => {
  const prefijo = `--${nombre}=`;
  const encontrado = process.argv.slice(2).find((a) => a.startsWith(prefijo));
  return encontrado ? encontrado.slice(prefijo.length).trim() : undefined;
};

const marketId = (arg('market') ?? '').toLowerCase();
const url = arg('url');
if (!marketId || !url) {
  console.error('Uso: node scripts/formato.ts --market=<mx|pa|ve> --url=<slug|URL>');
  process.exit(2);
}

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
const cfg = wpConfigFor(market);
if (!cfg) {
  console.error(`Sin credenciales de WordPress para ${marketId}`);
  process.exit(2);
}

const slug = url.includes('://') ? (new URL(url).pathname.split('/').filter(Boolean).pop() ?? '') : url;
const vivo = await fetchLivePost(cfg, slug, market.wpPostTypes);
if (!vivo) {
  console.error(`No se encontró la entrada «${slug}» en ${marketId}`);
  process.exit(1);
}

const diagnostico = diagnosticarFormato(vivo.content);
console.log(`FORMATO · ${marketId.toUpperCase()} · ${slug}`);
console.log(`  ${resumenFormato(diagnostico)}`);

if (diagnostico.veredicto === 'NUEVO') {
  console.log('  no hay nada que proponer: el cuerpo ya tiene el formato actual');
  process.exit(0);
}

const texto = textoPlano(vivo.content);
const propuesta = await generarFicha(llmConfigFromEnv(), vivo.title, texto);
if (!propuesta.ok) {
  console.log(`  sin propuesta: ${propuesta.error}`);
  if (propuesta.descartados.length > 0) console.log(`  datos descartados por no estar en el texto: ${propuesta.descartados.join(' · ')}`);
  process.exit(1);
}

const html = insertarFicha(vivo.content, {
  title: 'Datos clave',
  tag: 'Dato clave',
  items: propuesta.items,
});

const dir = join(ROOT, 'data', 'propuestas', `${marketId}-${slug}-formato`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'propuesta.html'), html, 'utf8');
writeFileSync(join(dir, 'ficha.json'), JSON.stringify(propuesta.items, null, 2), 'utf8');

console.log('  ficha propuesta:');
for (const it of propuesta.items) console.log(`    · ${it.value} — ${it.label}`);
if (propuesta.descartados.length > 0) {
  console.log(`  descartados por no estar en el texto: ${propuesta.descartados.join(' · ')}`);
}
console.log(`  propuesta guardada en ${dir}`);
console.log('  nada se escribió en WordPress');
