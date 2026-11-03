/** Compara el volumen de DataForSEO con el que devuelve Ahrefs. */
import { loadEnv } from '../src/auth.ts';
import { readCredentials, searchVolume } from '../src/connectors/dataforseo.ts';
loadEnv();

const creds = readCredentials();
const hojas = [
  { mercado: 'México', loc: 'Mexico', lang: 'es', kw: ['constancia de situacion fiscal', 'certifica', 'contalink', 'rfc consulta'] },
  { mercado: 'Panamá', loc: 'Panama', lang: 'es', kw: ['factura electronica'] },
];

for (const h of hojas) {
  const v = await searchVolume(h.kw, { locationName: h.loc, languageCode: h.lang, creds });
  console.log(`\n${h.mercado} · ${v.rows.length} fila(s) · ok=${v.ok} · coste ${v.cost} · ${v.error ?? ''}`);
  if (v.rows.length === 0) console.log(JSON.stringify(v).slice(0, 400));
  for (const r of v.rows) console.log(`  ${r.keyword.padEnd(34)} ${String(r.searchVolume ?? '—').padStart(8)}  cpc ${r.cpc ?? '—'}`);
  if (v.skipped.length > 0) console.log('  descartadas:', v.skipped.join(', '));
}
