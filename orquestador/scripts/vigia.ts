#!/usr/bin/env node
/**
 * Vigía del agente editorial IE — el que avisa cuando algo NO corrió.
 *
 * Por qué existe: el aviso de cada corrida lo manda el propio ciclo, así que si
 * la corrida muere antes (o sale por una de las ramas que cierran sin avisar),
 * no queda nadie para contarlo. Y el fallo más trampa no es el error: es la
 * corrida que termina «ok» y no deja nada.
 *
 * Patrón vigía: si todo está bien NO imprime nada. Cuando hay un aviso, significa
 * algo. No usa modelo: cuesta cero y puede correr dos veces al día.
 *
 * Uso:
 *   node scripts/vigia.ts                 # imprime solo si hay problema
 *   node scripts/vigia.ts --todo          # imprime el estado aunque esté bien
 *   node scripts/vigia.ts --send          # además lo manda al canal de Google Chat
 *   node scripts/vigia.ts --hours=3       # margen para «corrió y no dejó nada»
 *
 * Programación recomendada (hora del operador): 09:00 y 11:00, después de las
 * corridas de los tres mercados. A las 09:00 detecta fallos; a las 11:00 detecta
 * «corrió y no dejó nada», que necesita margen para no dar falsa alarma.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { loadEnv, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';

loadEnv();

const args = process.argv.slice(2);
const flag = (k: string): boolean => args.includes(`--${k}`);
const arg = (k: string, d: string): string => args.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;

const HORAS = Number(arg('hours', '3'));
const HORAS_FALLO = 26;
const DIAS_SIN_PIEZA = 2;
const ahora = new Date();
const horas = (iso: string | undefined): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? (ahora.getTime() - t) / 3_600_000 : null;
};

const leerJson = <T,>(ruta: string): T | null => {
  try {
    return existsSync(ruta) ? (JSON.parse(readFileSync(ruta, 'utf8')) as T) : null;
  } catch {
    return null;
  }
};

/** Fecha de la última pieza propuesta para ese mercado (carpeta más reciente). */
const ultimaPieza = (mercado: string): Date | null => {
  const dir = join(ROOT, 'data', 'propuestas');
  if (!existsSync(dir)) return null;
  const propias = readdirSync(dir)
    .filter((d) => d.startsWith(`${mercado}-`))
    .map((d) => {
      try {
        return statSync(join(dir, d)).mtime;
      } catch {
        return null;
      }
    })
    .filter((d): d is Date => d !== null);
  return propias.length > 0 ? new Date(Math.max(...propias.map((d) => d.getTime()))) : null;
};

type Latido = { market: string; inicio: string; disparador?: string; fin?: string; resultado?: string; detalle?: string };
type CacheNovedades = { vistos?: Record<string, { fecha?: string; resultado?: string }> };

/**
 * Corridas del mercado, leídas del histórico append-only (`corridas.log`).
 *
 * El JSON `<mercado>.json` es UNO por mercado y lo reescribe cada proceso: con el
 * carril `ambos` corren dos (creador y optimizador) y el último borra al primero,
 * así que puede esconder un fallo. El log tiene una línea por corrida.
 * Formato: `2026-11-30T19:39:59.865Z · mx · cron · fallido · detalle`
 */
const corridasDelMercado = (mercado: string): Latido[] => {
  const ruta = join(ROOT, 'data', 'estado', 'corridas.log');
  if (!existsSync(ruta)) return [];
  try {
    return readFileSync(ruta, 'utf8')
      // Sin escapes en el fuente: se parte por salto de línea y `trim()` se come el CR.
      .split(String.fromCharCode(10))
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => l.split(' · '))
      .filter((p) => p.length >= 4 && p[1] === mercado)
      .map((p) => ({ market: p[1]!, inicio: p[0]!, disparador: p[2], resultado: p[3], detalle: p.slice(4).join(' · ') }))
      .sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  } catch {
    return [];
  }
};

const problemas: string[] = [];
const estadoOk: string[] = [];

const { markets } = loadMarkets(join(ROOT, 'config', 'markets'));
const pedido = arg('market', '');
const ids = pedido ? [pedido] : markets.filter((m) => m.active !== false).map((m) => m.id);

for (const id of ids) {
  const etiqueta = id.toUpperCase();
  getMarket(markets, id); // valida que el mercado existe y la config carga

  const latido = leerJson<Latido>(join(ROOT, 'data', 'estado', 'corridas', `${id}.json`));
  const historial = corridasDelMercado(id);
  const ultimaCorrida = historial.at(-1);
  if (!latido && historial.length === 0) {
    problemas.push(`${etiqueta}: nunca ha corrido (no hay latido en data/estado/corridas/${id}.json)`);
    continue;
  }

  // Corrida colgada: el latido abierto del mercado (esto sí vive en el JSON).
  const desdeInicio = latido ? horas(latido.inicio) : null;
  if (latido && desdeInicio !== null && !latido.fin && desdeInicio > 2) {
    problemas.push(
      `${etiqueta}: corrida colgada — empezó hace ${Math.round(desdeInicio)} h y no registró final` +
        (latido.detalle ? ` (último paso: ${latido.detalle})` : ''),
    );
  }

  // Fallo reciente: se mira el histórico, que no se pisa entre carriles.
  const falloReciente = [...historial].reverse().find((c) => c.resultado === 'fallido' && (horas(c.inicio) ?? 999) <= HORAS_FALLO);
  const okReciente = [...historial].reverse().find((c) => c.resultado === 'ok' && (horas(c.inicio) ?? 999) <= HORAS_FALLO);
  if (falloReciente && (!okReciente || falloReciente.inicio > okReciente.inicio)) {
    problemas.push(
      `${etiqueta}: la última corrida falló hace ${Math.round(horas(falloReciente.inicio) ?? 0)} h` +
        (falloReciente.detalle ? ` — ${falloReciente.detalle.slice(0, 160)}` : ''),
    );
  } else if (historial.length === 0 && latido?.resultado === 'fallido' && desdeInicio !== null && desdeInicio <= HORAS_FALLO) {
    problemas.push(`${etiqueta}: la última corrida falló hace ${Math.round(desdeInicio)} h`);
  }

  const pieza = ultimaPieza(id);
  if (!pieza) {
    problemas.push(`${etiqueta}: no hay ninguna propuesta en data/propuestas (el mercado no ha producido nunca)`);
  } else {
    const dias = (ahora.getTime() - pieza.getTime()) / 86_400_000;
    if (dias > DIAS_SIN_PIEZA) {
      problemas.push(`${etiqueta}: ${Math.floor(dias)} días sin una pieza nueva (la última fue ${pieza.toISOString().slice(0, 10)})`);
    }
    // «Corrió y no dejó nada»: la última corrida «ok» ya terminó hace más de N
    // horas y la pieza más nueva es anterior a su arranque.
    const referencia = okReciente ?? ultimaCorrida;
    const desdeRef = horas(referencia?.inicio);
    if (referencia && referencia.resultado === 'ok' && desdeRef !== null && desdeRef > HORAS && desdeRef < HORAS_FALLO) {
      if (pieza.getTime() < new Date(referencia.inicio).getTime()) {
        problemas.push(
          `${etiqueta}: corrió hace ${Math.round(desdeRef)} h, terminó «ok» y NO dejó pieza nueva` +
            (referencia.detalle ? ` (terminó en «${referencia.detalle.slice(0, 80)}»)` : ''),
        );
      }
    }
  }

  // Radar: el caché guarda cada titular evaluado (`vistos`). Si no aparece uno
  // nuevo en tres días, el radar está leyendo fuentes vacías o está apagado.
  const cache = leerJson<CacheNovedades>(join(ROOT, 'data', 'estado', 'novedades', `${id}.json`));
  if (cache?.vistos) {
    const fechas = Object.values(cache.vistos)
      .map((v) => v.fecha)
      .filter((f): f is string => typeof f === 'string' && f.length > 0)
      .sort();
    const ultima = fechas.at(-1);
    const diasRadar = ultima ? (ahora.getTime() - new Date(ultima).getTime()) / 86_400_000 : null;
    if (diasRadar !== null && diasRadar > 3) {
      problemas.push(`radar: no evalúa un titular nuevo desde hace ${Math.floor(diasRadar)} días (fuentes vacías o radar apagado)`);
    }
  }

  if (problemas.length === 0) {
    estadoOk.push(
      `${etiqueta}: ok · última corrida ${latido?.fin ? latido.fin.slice(0, 16).replace('T', ' ') : 'sin cerrar'} (${latido?.resultado ?? 'n/d'})`,
    );
  }
}

if (problemas.length === 0) {
  if (flag('todo')) console.log(`Vigía IE · todo en orden\n${estadoOk.join('\n')}`);
  process.exit(0);
}

const texto = [`🔴 Vigía IE · ${problemas.length} problema(s)`, '', ...problemas.map((p) => `· ${p}`)].join('\n');
console.log(texto);

if (flag('send')) {
  const webhook = process.env.GCHAT_WEBHOOK_URL;
  if (!webhook) {
    console.error('--send sin GCHAT_WEBHOOK_URL: el texto queda solo en la salida.');
    process.exit(0);
  }
  try {
    const { postText } = await import('../src/connectors/gchat.ts');
    await postText(webhook, texto);
  } catch (err) {
    console.error(`no se pudo enviar al canal: ${(err as Error).message}`);
  }
}
