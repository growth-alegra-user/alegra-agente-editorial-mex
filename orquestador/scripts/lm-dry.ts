import { existsSync } from 'node:fs';
import { loadEnv } from '../src/auth.ts';
import { loadTools } from '../src/drafts/tools.ts';
import { decidirLeadMagnet, bloqueAviso, type Herramienta } from '../src/jobs/leadMagnets.ts';
loadEnv();

const casos = [
  { market: 'mx', keyword: 'declaracion mensual sat', intencion: 'presentar la declaracion mensual', yaTiene: true },
  { market: 'pa', keyword: 'validar factura electronica panama', intencion: 'validar una factura', yaTiene: true },
  { market: 've', keyword: 'declaracion de impuesto sobre la renta', intencion: 'declarar islr', yaTiene: false },
];

for (const c of casos) {
  const cat = loadTools('config/tools', c.market) as unknown as Array<Record<string, unknown>>;
  const catalogo: Herramienta[] = cat.map((t) => ({
    id: String(t['id']), title: String(t['name']), publicUrl: String(t['url']),
    program: 'IE', market: c.market, type: 'calculadora', status: 'publish', targetIcp: 'empresario',
    primaryIntent: String(t['what'] ?? ''), topics: (t['fitFor'] as string[]) ?? [],
    applicableCountries: [c.market], description: String(t['what'] ?? ''), inputs: [], outputs: [],
    ...(t['verifiedAt'] ? { lastVerifiedAt: String(t['verifiedAt']) } : {}),
  }));
  const configurado = existsSync(`config/tools/${c.market}.json`);
  const d = decidirLeadMagnet({
    catalogo,
    market: c.market,
    intencion: c.intencion,
    keyword: c.keyword,
    yaTieneHerramienta: c.yaTiene,
    catalogoEstado: !configurado ? 'NOT_CONFIGURED' : catalogo.length === 0 ? 'EMPTY_VERIFIED' : 'EMPTY_VERIFIED',
  });
  console.log(`\n${c.market.toUpperCase()} · ${c.keyword} · catálogo ${catalogo.length}`);
  console.log(bloqueAviso(d));
}
