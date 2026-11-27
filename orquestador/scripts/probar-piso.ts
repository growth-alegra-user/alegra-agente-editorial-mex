#!/usr/bin/env node
/**
 * PRUEBA DEL PISO DE PRODUCCIÓN — solo lectura, cero tokens.
 *
 * Responde con datos reales de Search Console qué consultas ofrece hoy cada
 * mercado cuando se agota el carril de intervención, y comprueba las dos cosas
 * que se arreglaron:
 *
 *   1. Una consulta donde ya aparecemos en el top 15 NO es un hueco: tiene
 *      página y se interviene. («consultar rfc», 10.405 impresiones, posición
 *      11,5, es el caso que dejó a México cuatro mañanas en blanco.)
 *   2. Aun con 250 impresiones hay de dónde crear si está fuera del top 15.
 *
 * Uso:  node scripts/probar-piso.ts [--market=mx] [--market=pa] [--market=ve]
 */

import { getGscAccessToken, loadEnv } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { huecosDeContenido } from '../src/jobs/pareto.ts';
import type { GscRow } from '../src/core/types.ts';

loadEnv();

const args = process.argv.slice(2);
const mercados = args
  .filter((a) => a.startsWith('--market='))
  .map((a) => a.slice('--market='.length));
if (mercados.length === 0) mercados.push('mx', 'pa', 've');

const now = new Date();
const { markets } = loadMarkets('config/markets');

for (const id of mercados) {
  const market = getMarket(markets, id);
  console.log(`\n=== ${id.toUpperCase()} · ${market.gscProperty} ===`);
  try {
    const { token } = await getGscAccessToken(now);
    const r = await querySearchAnalytics({
      accessToken: token,
      siteUrl: market.gscProperty,
      window: windowEndingAt(reportingCutoff(now, 3), 90),
      dimensions: ['query', 'page'],
      rowLimit: 25_000,
      maxRows: 50_000,
    });
    // La propiedad de Search Console es de todo el dominio: sin filtrar por la
    // ruta del mercado, los tres mercados leerían las mismas consultas.
    const base = market.basePath || '/';
    const filas = ((r.rows ?? []) as unknown as GscRow[]).filter((f) =>
      String(f.page ?? '').includes(base),
    );
    if (filas.length === 0) {
      console.log('  sin filas de Search Console en la ventana');
      continue;
    }

    const peldaño1 = huecosDeContenido(filas as never, { minimoImpresiones: 500, desdePosicion: 15, top: 8 });
    const peldaño2 = huecosDeContenido(filas as never, { minimoImpresiones: 250, desdePosicion: 15, top: 8 });

    const mostrar = (titulo: string, lista: typeof peldaño1): void => {
      console.log(`  ${titulo} (${lista.length})`);
      for (const h of lista.slice(0, 6)) {
        console.log(
          `    · «${h.consulta}» — ${Math.round(h.impresiones).toLocaleString('es-MX')} impr · mejor pos ${h.mejorPosicion.toFixed(1)}`,
        );
      }
      if (lista.length === 0) console.log('    (ninguno)');
    };

    mostrar('Peldaño 1 · 500 impresiones, fuera del top 15', peldaño1);
    mostrar('Peldaño 2 · 250 impresiones, fuera del top 15', peldaño2);

    // La consulta que bloqueó México: ¿sigue colándose?
    const sospechosa = filas.find((f) => /consultar rfc/i.test(String(f.query ?? '')));
    if (sospechosa) {
      const enP1 = peldaño1.some((h) => /consultar rfc/i.test(h.consulta));
      const enP2 = peldaño2.some((h) => /consultar rfc/i.test(h.consulta));
      console.log(
        `  «consultar rfc»: posición ${Number(sospechosa.position ?? 0).toFixed(1)} → ` +
          `peldaño 1 ${enP1 ? 'SÍ (mal)' : 'no'} · peldaño 2 ${enP2 ? 'SÍ (mal)' : 'no'}`,
      );
    }
  } catch (e) {
    console.log(`  no se pudo leer Search Console: ${e instanceof Error ? e.message : String(e)}`);
  }
}

console.log('\n(solo lectura: no se escribió nada, no se gastó ningún token)');
