#!/usr/bin/env node
/**
 * Captura fixtures del ciclo SIN coste: solo WordPress (lectura) y GSC, que son
 * gratuitos. Ahrefs, Search Console y el modelo NO se llaman: sus respuestas se toman del
 * último artefacto guardado en data/propuestas/<...>/.
 *
 * Uso: node scripts/capturar-fixtures-ciclo.ts --market=mx --desde=data/propuestas/mx-constancia-de-situacion-fiscal
 */

import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor, fetchInventory } from '../src/connectors/wordpress.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, d?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};

const marketId = get('market', 'mx')!;
const desde = get('desde', 'data/propuestas/mx-constancia-de-situacion-fiscal')!;

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);

const wpCfg = wpConfigFor(market);
if (!wpCfg) throw new Error('sin credenciales de WordPress');

// 1. Inventario real (gratuito)
const inv = await fetchInventory(wpCfg, { types: market.wpPostTypes, perPage: 100, maxPages: 3 });

// 2. Consultas reales de GSC (gratuito)
const now = new Date();
const window = windowEndingAt(reportingCutoff(now, 3), 28);
const { token } = await getGscAccessToken(now);
const ISO3: Record<string, string> = { MX: 'MEX', CO: 'COL', PA: 'PAN', CR: 'CRI', DO: 'DOM', VE: 'VEN' };
const pais = ISO3[market.countryCode] ?? market.countryCode;

const gsc = await querySearchAnalytics({
  accessToken: token,
  siteUrl: market.gscProperty,
  window,
  dimensions: ['query', 'country'],
  rowLimit: 5000,
  maxRows: 5000,
});

const rows = (gsc.rows ?? [])
  .filter((r) => (!r.country || r.country === pais) && typeof r.query === 'string' && r.query !== '')
  .sort((a, b) => b.impressions - a.impressions)
  .slice(0, 40)
  .map((r) => ({
    query: r.query as string,
    country: (r.country as string) ?? pais,
    clicks: r.clicks,
    impressions: r.impressions,
    ctr: r.ctr ?? 0,
    position: r.position ?? 0,
  }));

// 3. Artefactos guardados (respuestas ya pagadas en una corrida anterior)
const dirArtefactos = join(ROOT, desde);
const briefPath = join(dirArtefactos, 'brief.md');
const contenidoPath = join(dirArtefactos, 'contenido.json');
if (!existsSync(briefPath) || !existsSync(contenidoPath)) {
  throw new Error(`faltan artefactos en ${dirArtefactos}: se esperan brief.md y contenido.json`);
}

const briefMarkdown = readFileSync(briefPath, 'utf8');
const draftContent = JSON.parse(readFileSync(contenidoPath, 'utf8'));

// 4. Respuestas de Ahrefs ya registradas en la corrida real
//    (no se vuelven a pedir: cada consulta cuesta unidades).
const fixture = {
  capturadoEn: now.toISOString(),
  mercado: marketId,
  nota:
    'Inventario y consultas son reales (WordPress y GSC, gratuitos). SERP y volumen son los ' +
    'registrados en la corrida real del 2026-10-29; el contenido del modelo se reproduce desde ' +
    'el artefacto guardado. No se hicieron llamadas de pago al generar este archivo.',
  inventory: inv.articles.slice(0, 400).map((a) => ({ url: a.url, slug: a.slug, title: a.slug.replace(/-/g, ' ') })),
  gscRows: rows,
  serp: {
    'constancia de situacion fiscal': [
      'https://www.sat.gob.mx/aplicacion/operacion/53027/genera-tu-constancia-de-situacion-fiscal',
      'https://www.gob.mx/sat',
      'https://www.facebook.com/sat',
      'https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/',
    ],
  },
  volume: { 'constancia de situacion fiscal': 1000000 },
  official: [
    {
      id: 'sat-csf',
      title: 'Constancia de Situación Fiscal, trámite gratuito que se expide fácilmente',
      institution: 'Servicio de Administración Tributaria',
      url: 'https://www.gob.mx/sat/prensa/constancia-de-situacion-fiscal-tramite-gratuito-que-se-expide-facilmente-022-2025',
      covers: ['constancia de situación fiscal'],
      verifiedAt: '2026-10-29',
      verifiedHttp: 200,
    },
  ],
  briefMarkdown,
  draftContent,
};

const out = join(ROOT, 'test', 'fixtures', 'ciclo', `${marketId}.json`);
mkdirSync(join(ROOT, 'test', 'fixtures', 'ciclo'), { recursive: true });
writeFileSync(out, JSON.stringify(fixture, null, 2), 'utf8');

console.log(`fixture escrito: ${out}`);
console.log(`  inventario: ${fixture.inventory.length} entradas`);
console.log(`  consultas GSC: ${fixture.gscRows.length}`);
console.log(`  brief: ${briefMarkdown.length} caracteres · contenido modelo: ${Object.keys(draftContent).join(', ')}`);
