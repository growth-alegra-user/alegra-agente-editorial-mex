/** Prueba en vivo del conector de Ahrefs: volumen y SERP. */
import { ahrefsDisponible, keywordOverview, serpTop } from '../src/connectors/ahrefs.ts';

if (!ahrefsDisponible()) {
  console.log('sin AHREFS_API_TOKEN en el entorno');
  process.exit(1);
}

const kw = ['constancia de situacion fiscal', 'certifica', 'contalink', 'rfc consulta'];
const vol = await keywordOverview(kw, 'mx');
console.log(`volumen · ok=${vol.ok} · filas=${vol.rows.length} · unidades=${vol.units} ${vol.error ?? ''}`);
for (const r of vol.rows) {
  console.log(`  ${r.keyword.padEnd(34)} vol ${String(r.volume ?? '—').padStart(8)} · dif ${String(r.difficulty ?? '—').padStart(3)} · tráfico ${String(r.trafficPotential ?? '—').padStart(7)} · ${r.intents.join('/')}`);
}

const serp = await serpTop('certifica', 'mx');
console.log(`\nserp · ok=${serp.ok} · filas=${serp.rows.length} · unidades=${serp.units} ${serp.error ?? ''}`);
for (const s of serp.rows.slice(0, 5)) console.log(`  ${s.position} · ${s.url.slice(0, 80)}`);
