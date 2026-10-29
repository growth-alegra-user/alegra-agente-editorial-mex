/**
 * Ejecución de UN mercado.
 *
 * Es la unidad que el orquestador despacha. No sabe nada de otros mercados:
 * recibe un perfil y devuelve alertas, reporte y costo. Ese aislamiento es lo
 * que hace que el multipaís sea seguro, no la redacción del prompt.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Market, DataGap, GscRow, SerpSignal } from './core/types.ts';
import type { DemandInfo } from './core/scoring.ts';
import { classifyUrl } from './core/url-market.ts';
import { previousWindow, reportingCutoff, windowEndingAt } from './core/periods.ts';
import { deltaPct } from './core/metrics.ts';
import { querySearchAnalytics } from './connectors/gsc.ts';
import { searchVolume, serpOrganic, MAX_WORDS_PER_KEYWORD, type DfsCredentials } from './connectors/dataforseo.ts';
import { fetchMarketSessions, normalizePagePath } from './connectors/ga4.ts';
import { fetchInventory, wpConfigFor } from './connectors/wordpress.ts';
import type { EngagementInfo } from './core/scoring.ts';
import type { ArticleInfo } from './core/detectors.ts';
import { enrichAlerts, runAlertas, topN, type AlertasResult } from './pipeline/alertas.ts';
import { renderReport } from './report/markdown.ts';

export const SHORTLIST = 40;

export type Budget = { remaining: number };

export type RunMarketDeps = {
  now: Date;
  days: number;
  offline: boolean;
  noDfs: boolean;
  serpN: number;
  accessToken: string | null;
  /** Token con scope analytics.readonly. null = GA4 no disponible. */
  ga4Token: string | null;
  creds: DfsCredentials | null;
  /** Presupuesto compartido de la corrida. null = sin límite. */
  budget: Budget | null;
  outDir: string;
  log: (msg: string) => void;
};

export type MarketRun = {
  market: Market;
  result: AlertasResult;
  mdPath: string;
  jsonPath: string;
  costUsd: number;
  error?: string;
};

function loadFixtures(marketId: string, which: 'current' | 'previous'): GscRow[] {
  const path = join(process.cwd(), 'test', 'fixtures', marketId, `${which}.json`);
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as GscRow[];
  } catch {
    throw new Error(`No hay fixture en ${path}. Corre primero: npm run gsc:capture -- --market=${marketId}`);
  }
}

export async function runMarket(market: Market, deps: RunMarketDeps): Promise<MarketRun> {
  const { now, days, offline, noDfs, serpN, accessToken, ga4Token, creds, budget, outDir, log } = deps;

  const cutoff = reportingCutoff(now);
  const currentWindow = windowEndingAt(cutoff, days);
  const prevWindow = previousWindow(currentWindow);

  const gaps: DataGap[] = [];
  let currentRows: GscRow[];
  let previousRows: GscRow[];
  const inventory: ArticleInfo[] = [];
  let wpTotal = 0;

  // ── WordPress: inventario editorial (solo lectura) ──────────────────────
  if (!offline) {
    const wpCfg = wpConfigFor(market);
    if (!wpCfg) {
      gaps.push({
        source: 'WORDPRESS',
        scope: `wp.${market.id}`,
        reason: 'MISSING_CREDENTIAL',
        detail: `Faltan WP_${market.wpSiteKey ?? '??'}_BASE_URL / _USER / _APP_PASSWORD`,
        blocks: ['inventario', 'detección de «sin tracción»', 'edad del artículo'],
      });
    } else {
      const inv = await fetchInventory(wpCfg, { types: market.wpPostTypes });
      if (!inv.ok) {
        gaps.push({
          source: 'WORDPRESS',
          scope: `wp.${market.id}`,
          reason: 'API_ERROR',
          detail: inv.error,
          blocks: ['inventario', 'detección de «sin tracción»'],
        });
      } else {
        const nowMs = now.getTime();
        for (const a of inv.articles) {
          // WordPress devuelve fecha local sin zona. Se interpreta como UTC:
          // el error máximo es el desfase horario (≤1 día) y aquí se razona en días.
          const t = Date.parse(`${a.date}Z`);
          if (!Number.isFinite(t)) continue;
          inventory.push({
            url: a.url,
            date: a.date,
            modified: a.modified,
            ageDays: Math.floor((nowMs - t) / 86_400_000),
          });
        }
        log(`  ${market.id}: WordPress ${inv.total.toLocaleString('es-MX')} publicados · ${inventory.length} con edad calculable`);
        wpTotal = inv.total;
      }
    }
  }

  if (offline) {
    currentRows = loadFixtures(market.id, 'current');
    previousRows = loadFixtures(market.id, 'previous');
    gaps.push({
      source: 'GSC',
      scope: `gsc.${market.id}`,
      reason: 'NOT_IMPLEMENTED',
      detail: 'Modo offline: datos leídos de fixtures locales, no de la API',
      blocks: [],
    });
  } else {
    if (!accessToken) throw new Error(`Sin token de GSC para el mercado ${market.id}`);
    const pageContains = market.basePath || '/';
    const [cur, prev] = await Promise.all([
      querySearchAnalytics({
        accessToken,
        siteUrl: market.gscProperty,
        window: currentWindow,
        dimensions: ['page'],
        pageContains,
      }),
      querySearchAnalytics({
        accessToken,
        siteUrl: market.gscProperty,
        window: prevWindow,
        dimensions: ['page'],
        pageContains,
      }),
    ]);

    if (!cur.ok) {
      gaps.push({
        source: 'GSC',
        scope: `gsc.${market.id}.current`,
        reason: 'API_ERROR',
        detail: cur.error,
        blocks: ['todas las alertas'],
      });
    }
    if (!prev.ok) {
      gaps.push({
        source: 'GSC',
        scope: `gsc.${market.id}.previous`,
        reason: 'API_ERROR',
        detail: prev.error,
        blocks: ['comparaciones de periodo'],
      });
    }

    currentRows = cur.rows;
    previousRows = prev.rows;
  }

  log(`  ${market.id}: GSC ${currentRows.length} filas / ${previousRows.length} anteriores`);

  if (currentRows.length === 0) {
    gaps.push({
      source: 'GSC',
      scope: `gsc.${market.id}.current`,
      reason: 'EMPTY_RESULT',
      detail: 'La consulta no devolvió filas para este mercado',
      blocks: ['todas las alertas'],
    });
  }

  const result = runAlertas({
    market,
    current: currentRows,
    previous: previousRows,
    currentWindow: { start: currentWindow.start, end: currentWindow.end },
    previousWindow: { start: prevWindow.start, end: prevWindow.end },
    gaps,
    inventory,
  });

  result.alerts = topN(result.alerts, SHORTLIST);
  let costUsd = 0;

  if (wpTotal > 0) result.inventory = { total: wpTotal, withAge: inventory.length };

  // Mapas de enriquecimiento. Cada fuente llena el suyo y se aplican una vez.
  const demandByPage = new Map<string, DemandInfo>();
  const serpByPage = new Map<string, SerpSignal>();
  const engagementByPage = new Map<string, EngagementInfo>();

  // ── GA4: North Star Metric satélite (sesiones + sesiones con interacción) ─
  if (!offline && market.ga4PropertyId && ga4Token) {
    const [ga4Cur, ga4Prev] = await Promise.all([
      fetchMarketSessions({
        accessToken: ga4Token,
        propertyId: market.ga4PropertyId,
        host: market.host,
        pathPrefix: market.basePath,
        window: currentWindow,
      }),
      fetchMarketSessions({
        accessToken: ga4Token,
        propertyId: market.ga4PropertyId,
        host: market.host,
        pathPrefix: market.basePath,
        window: prevWindow,
      }),
    ]);

    if (ga4Cur.ok) {
      result.nsm = {
        sessions: ga4Cur.sessions,
        engagedSessions: ga4Cur.engagedSessions,
        engagementRate: ga4Cur.engagementRate,
        sessionsDelta: ga4Prev.ok ? deltaPct(ga4Cur.sessions, ga4Prev.sessions) : null,
        engagedDelta: ga4Prev.ok ? deltaPct(ga4Cur.engagedSessions, ga4Prev.engagedSessions) : null,
        pages: ga4Cur.pageCount,
      };

      for (const alert of result.alerts) {
        let path = '';
        try {
          path = normalizePagePath(new URL(alert.url).pathname);
        } catch {
          continue;
        }
        const row = ga4Cur.pages.get(path);
        if (!row) continue;
        engagementByPage.set(alert.url, {
          sessions: row.sessions,
          engagedSessions: row.engagedSessions,
          engagementRate: row.engagementRate,
          source: 'GA4',
        });
      }

      log(
        `  ${market.id}: GA4 ${ga4Cur.sessions.toLocaleString('es-MX')} sesiones · ${ga4Cur.engagedSessions.toLocaleString('es-MX')} con interacción (${Math.round(ga4Cur.engagementRate * 100)}%)`,
      );
    } else {
      gaps.push({
        source: 'GA4',
        scope: `ga4.${market.id}`,
        reason: 'API_ERROR',
        detail: ga4Cur.error,
        blocks: ['North Star Metric satélite'],
      });
    }
  } else if (!offline && !market.ga4PropertyId) {
    gaps.push({
      source: 'GA4',
      scope: `ga4.${market.id}`,
      reason: 'MISSING_CREDENTIAL',
      detail: 'Mercado sin ga4PropertyId configurado',
      blocks: ['North Star Metric satélite'],
    });
  }

  // ── DataForSEO: volumen + SERP ──────────────────────────────────────────
  const canSpend = (estimate: number) => budget === null || budget.remaining - estimate > 0;

  if (!offline && !noDfs && creds && accessToken) {
    if (!canSpend(0.1)) {
      gaps.push({
        source: 'DATAFORSEO',
        scope: `dfs.${market.id}`,
        reason: 'RATE_LIMITED',
        detail: 'Presupuesto de la corrida agotado; se omite el enriquecimiento',
        blocks: ['volumen de búsqueda', 'SERP en vivo', 'criterio AEO'],
      });
      log(`  ${market.id}: presupuesto agotado, sin DataForSEO`);
    } else {
      try {
        const pq = await querySearchAnalytics({
          accessToken,
          siteUrl: market.gscProperty,
          window: currentWindow,
          dimensions: ['page', 'query'],
          pageContains: market.basePath || '/',
          rowLimit: 25_000,
          maxRows: 50_000,
        });

        const primary = new Map<string, { query: string; impressions: number }>();
        if (pq.ok) {
          for (const row of pq.rows) {
            if (!row.page || !row.query) continue;
            if (classifyUrl(row.page, [market]).reason !== 'MATCH') continue;
            const known = primary.get(row.page);
            if (!known || row.impressions > known.impressions) {
              primary.set(row.page, { query: row.query, impressions: row.impressions });
            }
          }
        } else {
          gaps.push({
            source: 'GSC',
            scope: `gsc.${market.id}.page_query`,
            reason: 'API_ERROR',
            detail: pq.error,
            blocks: ['consulta principal por página'],
          });
        }

        const keywords = [
          ...new Set(
            result.alerts
              .map((a) => primary.get(a.url)?.query)
              .filter((q): q is string => typeof q === 'string' && q.length > 0),
          ),
        ];

        const volume = await searchVolume(keywords, {
          locationName: market.dfsLocation,
          languageCode: market.languageCode,
          creds,
        });
        costUsd += volume.cost;
        if (budget) budget.remaining -= volume.cost;

        if (!volume.ok) {
          gaps.push({
            source: 'DATAFORSEO',
            scope: `dfs.${market.id}.search_volume`,
            reason: 'API_ERROR',
            detail: volume.error,
            blocks: ['volumen de búsqueda'],
          });
        }
        if (volume.skipped.length > 0) {
          gaps.push({
            source: 'DATAFORSEO',
            scope: `dfs.${market.id}.search_volume.skipped`,
            reason: 'NOT_IMPLEMENTED',
            detail: `${volume.skipped.length} consultas descartadas por superar ${MAX_WORDS_PER_KEYWORD} palabras (límite del proveedor). Ejemplo: "${volume.skipped[0]}"`,
            blocks: ['volumen de esas consultas'],
          });
        }

        const volumeByKeyword = new Map(volume.rows.map((r) => [r.keyword.toLowerCase(), r.searchVolume]));

        for (const alert of result.alerts) {
          const p = primary.get(alert.url);
          if (!p) continue;
          const vol = volumeByKeyword.get(p.query.toLowerCase()) ?? null;
          demandByPage.set(alert.url, {
            volume: vol,
            primaryQuery: p.query,
            source: vol !== null && vol > 0 ? 'DATAFORSEO' : 'GSC_PROXY',
          });
        }

        // SERP: sólo las primeras N. Cada consulta cuesta, y con 3 ya se ve el patrón.
        let serpQueries = 0;
        let serpCost = 0;

        if (serpN > 0) {
          for (const alert of result.alerts.slice(0, serpN)) {
            const p = primary.get(alert.url);
            if (!p) continue;
            if (!canSpend(0.01)) break;

            const serp = await serpOrganic(p.query, {
              locationName: market.dfsLocation,
              languageCode: market.languageCode,
              creds,
              depth: 10,
            });
            serpCost += serp.cost;
            if (budget) budget.remaining -= serp.cost;
            if (!serp.ok) {
              gaps.push({
                source: 'DATAFORSEO',
                scope: `dfs.${market.id}.serp`,
                reason: 'API_ERROR',
                detail: serp.error,
                blocks: ['SERP en vivo', 'criterio AEO'],
              });
              break;
            }
            serpQueries += 1;
            const alegra = serp.items.find((i) => i.domain.endsWith('alegra.com'));
            serpByPage.set(alert.url, {
              query: p.query,
              alegraRank: alegra ? alegra.position : null,
              paaCount: serp.peopleAlsoAsk.length,
              paaQuestions: serp.peopleAlsoAsk.slice(0, 5),
              topDomains: [...new Set(serp.items.map((i) => i.domain))].slice(0, 5),
              costUsd: serp.cost,
            });
          }
        }

        costUsd += serpCost;
        result.enrichment = {
          source: 'DATAFORSEO',
          keywords: keywords.length,
          withVolume: [...demandByPage.values()].filter((d) => d.source === 'DATAFORSEO').length,
          costUsd: volume.cost,
          serpQueries,
          serpCostUsd: serpCost,
        };

        log(
          `  ${market.id}: ${keywords.length} consultas · ${result.enrichment.withVolume} con volumen · SERP ${serpQueries} · $${(volume.cost + serpCost).toFixed(4)}`,
        );
      } catch (err) {
        gaps.push({
          source: 'DATAFORSEO',
          scope: `dfs.${market.id}`,
          reason: 'MISSING_CREDENTIAL',
          detail: (err as Error).message,
          blocks: ['volumen de búsqueda'],
        });
      }
    }
  }

  // Un solo repintado, con todas las fuentes que sí respondieron.
  if (demandByPage.size > 0 || serpByPage.size > 0 || engagementByPage.size > 0) {
    result.alerts = enrichAlerts(result.alerts, market, demandByPage, serpByPage, engagementByPage);
  }

  result.alerts = topN(result.alerts, SHORTLIST);

  mkdirSync(outDir, { recursive: true });
  const stamp = `${market.id}-${currentWindow.end}`;
  const mdPath = join(outDir, `${stamp}.md`);
  const jsonPath = join(outDir, `${stamp}.json`);

  writeFileSync(mdPath, renderReport(result, new Date()), 'utf8');
  writeFileSync(jsonPath, JSON.stringify({ ...result, generatedAt: new Date().toISOString() }, null, 2), 'utf8');

  return { market, result, mdPath, jsonPath, costUsd };
}
