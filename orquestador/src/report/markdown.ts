/** Generación del reporte en Markdown. Puro: recibe el resultado y devuelve texto. */

import type { AlertasResult, ScoredAlert } from '../pipeline/alertas.ts';
import { DECISION_LABEL } from '../core/scoring.ts';
import { pct, round } from '../core/metrics.ts';

const SEMAFORO_EMOJI: Record<string, string> = { ROJO: '🔴', AMARILLO: '🟡', VERDE: '🟢' };

const KIND_LABEL: Record<string, string> = {
  CTR_COLLAPSE: 'CTR roto',
  POSITION_DROP: 'Caída de posición',
  IMPRESSION_LOSS: 'Pérdida de clics',
  QUICK_WIN: 'Quick win',
  THIN_TRACTION: 'Sin tracción',
};

function shortPath(url: string, max = 62): string {
  try {
    const u = new URL(url);
    const p = u.pathname;
    return p.length > max ? `${p.slice(0, max - 1)}…` : p;
  } catch {
    return url.slice(0, max);
  }
}

function table(rows: string[][], headers: string[]): string {
  const head = `| ${headers.join(' | ')} |`;
  const sep = `|${headers.map(() => '---').join('|')}|`;
  const body = rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
  return [head, sep, body].join('\n');
}

function detailBlock(alert: ScoredAlert, index: number): string {
  const s = alert.score;
  const lines: string[] = [];
  lines.push(`#### ${index}. ${KIND_LABEL[alert.kind] ?? alert.kind} — \`${shortPath(alert.url, 70)}\``);
  lines.push('');
  lines.push(`**URL completa:** ${alert.url}`);
  lines.push('');
  lines.push(`**Acción propuesta:** ${DECISION_LABEL[alert.action]} · prioridad **${s.band}** · puntuación **${s.score}/100** · confianza ${s.confidence}`);
  lines.push('');
  lines.push('**Evidencia:**');
  for (const e of alert.evidence) lines.push(`- ${e}`);

  const parts = Object.entries(s.criteria)
    .map(([k, v]) => `${k} ${v.points}/${v.weight}`)
    .join(' · ');
  lines.push('');
  lines.push(`**Desglose:** ${parts || 'sin criterios calculables'}`);

  if (alert.demand) {
    lines.push('');
    if (alert.demand.source === 'DATAFORSEO' && alert.demand.volume !== null) {
      lines.push(
        `**Demanda (DataForSEO):** ${alert.demand.volume.toLocaleString('es-MX')} búsquedas/mes para \`${alert.demand.primaryQuery ?? '—'}\``,
      );
    } else {
      lines.push(
        `**Demanda:** sin volumen de DataForSEO; se usa el proxy de impresiones de GSC (consulta: \`${alert.demand.primaryQuery ?? '—'}\`)`,
      );
    }
  }

  if (alert.engagement) {
    lines.push('');
    lines.push(
      `**NSM satélite (GA4):** ${alert.engagement.sessions.toLocaleString('es-MX')} sesiones · ${alert.engagement.engagedSessions.toLocaleString('es-MX')} con interacción (${pct(alert.engagement.engagementRate)})`,
    );
  }

  if (alert.serp) {
    lines.push('');
    lines.push(
      `**SERP en vivo:** ${
        alert.serp.alegraRank === null
          ? 'Alegra NO aparece en el top 10'
          : `Alegra en posición ${alert.serp.alegraRank}`
      } · ${alert.serp.paaCount} preguntas en People Also Ask`,
    );
    if (alert.serp.paaQuestions.length > 0) {
      lines.push(`- PAA: ${alert.serp.paaQuestions.slice(0, 4).map((q) => `«${q}»`).join(' · ')}`);
    }
    if (alert.serp.topDomains.length > 0) {
      lines.push(`- Dominios en el top: ${alert.serp.topDomains.join(', ')}`);
    }
  }

  if (s.penalties.length > 0) {
    lines.push('');
    lines.push('**Penalizaciones:**');
    for (const p of s.penalties) lines.push(`- −${p.points} ${p.code}: ${p.reason}`);
  }

  if (s.missingCriteria.length > 0) {
    lines.push('');
    lines.push(`**Criterios no calculados** (sin fuente conectada): ${s.missingCriteria.join(', ')}`);
    lines.push(`Cobertura de datos: **${Math.round(s.coverage * 100)}%**`);
  }

  return lines.join('\n');
}

export function renderReport(result: AlertasResult, generatedAt: Date): string {
  const { market, totals, window } = result;
  const out: string[] = [];

  out.push(`# Alertas SEO — ${market.countryCode} (${market.locale})`);
  out.push('');
  out.push(`**Mercado:** \`${market.id}\` · **Host:** ${market.host}${market.basePath || '/'}`);
  out.push(`**Ventana actual:** ${window.current.start} → ${window.current.end}`);
  out.push(`**Ventana anterior:** ${window.previous.start} → ${window.previous.end}`);
  out.push(`**Fuente:** Google Search Console (\`${market.gscProperty}\`) · solo lectura`);
  out.push(`**Generado:** ${generatedAt.toISOString()}`);
  out.push('');

  out.push(`## ${SEMAFORO_EMOJI[result.semaforo] ?? ''} Semáforo: ${result.semaforo}`);
  out.push('');
  const d = (v: number | null) => (v === null ? 's/d' : `${v > 0 ? '+' : ''}${round(v * 100, 1)}%`);
  out.push(
    `- Clics: **${totals.clicks.toLocaleString('es-MX')}** (${d(totals.clicksDelta)})`,
  );
  out.push(
    `- Impresiones: **${totals.impressions.toLocaleString('es-MX')}** (${d(totals.impressionsDelta)})`,
  );
  out.push(`- CTR: **${pct(totals.ctr)}**`);
  out.push(`- Páginas del mercado con datos: ${totals.pages}`);
  out.push('');

  if (result.nsm) {
    const d2 = (v: number | null) => (v === null ? 's/d' : `${v > 0 ? '+' : ''}${round(v * 100, 1)}%`);
    out.push('### NSM satélite (GA4)');
    out.push('');
    out.push(`- Sesiones: **${result.nsm.sessions.toLocaleString('es-MX')}** (${d2(result.nsm.sessionsDelta)})`);
    out.push(
      `- Sesiones con interacción: **${result.nsm.engagedSessions.toLocaleString('es-MX')}** (${d2(result.nsm.engagedDelta)})`,
    );
    out.push(`- Tasa de interacción: **${pct(result.nsm.engagementRate)}**`);
    out.push('');
    out.push(
      '> Los **leads** no se miden aquí: llegan por formularios de HubSpot dentro de las herramientas. Esa capa se conecta aparte.',
    );
    out.push('');
  }

  const kinds = Object.entries(result.countsByKind);
  out.push('## Alertas detectadas');
  out.push('');
  if (kinds.length === 0) {
    out.push('Sin alertas en esta ventana.');
  } else {
    out.push(kinds.map(([k, n]) => `- ${KIND_LABEL[k] ?? k}: **${n}**`).join('\n'));
  }
  out.push('');

  const top = result.alerts.slice(0, 10);
  if (top.length > 0) {
    out.push('## Prioridad (máximo 10)');
    out.push('');
    out.push(
      table(
        top.map((a, i) => [
          String(i + 1),
          SEMAFORO_EMOJI[a.severity] ?? '',
          KIND_LABEL[a.kind] ?? a.kind,
          `\`${shortPath(a.url)}\``,
          round(a.current.position, 1).toFixed(1),
          pct(a.current.ctr),
          a.current.impressions.toLocaleString('es-MX'),
          a.demand?.volume !== null && a.demand?.volume !== undefined
            ? a.demand.volume.toLocaleString('es-MX')
            : '—',
          String(a.score.score),
          a.score.band,
          DECISION_LABEL[a.action],
        ]),
        ['#', '', 'Tipo', 'Ruta', 'Pos.', 'CTR', 'Impr.', 'Vol/mes', 'Punt.', 'Prioridad', 'Acción'],
      ),
    );
    out.push('');
  }

  if (top.length > 0) {
    out.push('## Detalle');
    out.push('');
    top.slice(0, 5).forEach((a, i) => {
      out.push(detailBlock(a, i + 1));
      out.push('');
    });
  }

  if (result.excluded.length > 0) {
    out.push('## URLs excluidas del mercado');
    out.push('');
    out.push(
      `El filtro de GSC trae rutas que no son del blog. Se descartaron **${result.excludedTotal} URLs**; se muestra un ejemplo por motivo:`,
    );
    out.push('');
    for (const ex of result.excluded) {
      out.push(`- \`${ex.url}\` — motivo: \`${ex.reason}\``);
    }
    out.push('');
  }

  if (result.mergedVariants > 0) {
    out.push(
      `> **${result.mergedVariants} variantes de URL** (http/https, www, query string) se consolidaron en su página canónica para no duplicar alertas. Se conservó la variante con más impresiones.`,
    );
    out.push('');
  }

  out.push('## Limitaciones de esta corrida');
  out.push('');
  out.push('Se declaran siempre. Un reporte sin limitaciones explícitas se lee como si fuera completo.');
  out.push('');
  const gaps = result.gaps.length > 0 ? result.gaps : [];
  if (gaps.length === 0) {
    out.push('- Sin huecos declarados por los conectores.');
  } else {
    for (const g of gaps) out.push(`- **${g.source}** (\`${g.scope}\`): ${g.reason} — ${g.detail ?? ''}`);
  }
  if (result.enrichment) {
    out.push(
      `- **DataForSEO:** conectado. ${result.enrichment.keywords} consultas enviadas · ${result.enrichment.withVolume} páginas con volumen · costo de la corrida ${result.enrichment.costUsd.toFixed(4)} USD. El volumen es de Google Ads; la competencia publicitaria no se usa como dificultad SEO.`,
    );
    out.push('- **Trends:** no consultado en esta corrida. Cuando se use, será popularidad relativa, nunca volumen.');
  } else {
    out.push('- **DataForSEO:** no consultado en esta corrida. La demanda se aproxima con impresiones de GSC (proxy declarado).');
  }
  if (result.nsm) {
    out.push(
      `- **GA4:** conectado (propiedad ${market.ga4PropertyId}). NSM satélite: sesiones y sesiones con interacción. Los leads requieren HubSpot y todavía no están conectados.`,
    );
  } else {
    out.push(
      '- **GA4:** no conectado en esta corrida. La NSM satélite (sesiones y sesiones con interacción) no es verificable y el impacto se mide en clics.',
    );
  }
  if (result.inventory) {
    out.push(
      `- **WordPress:** conectado. ${result.inventory.total.toLocaleString('es-MX')} artículos publicados; la edad se pudo calcular en ${result.inventory.withAge.toLocaleString('es-MX')}.`,
    );
  } else {
    const wpGap = result.gaps.find((g) => g.source === 'WORDPRESS');
    out.push(
      `- **WordPress:** sin inventario (${wpGap?.reason ?? 'SIN_DATOS'}). No se detecta «sin tracción»: hacen falta credenciales de este mercado.`,
    );
  }
  if (result.enrichment?.serpQueries) {
    out.push(
      `- **SERP en vivo:** consultada en ${result.enrichment.serpQueries} consultas (costo ${(result.enrichment.serpCostUsd ?? 0).toFixed(4)} USD). El criterio AEO se estima por presencia en el top 10 y existencia de PAA: es un proxy declarado, no citación real en motores de respuesta.`,
    );
  } else {
    out.push('- **SERP en vivo:** no consultada en esta corrida. No hay People Also Ask ni posiciones de competidores.');
  }
  out.push('');
  out.push('---');
  out.push('');
  out.push('_Reporte generado por el motor determinista. Ninguna cifra proviene de un modelo de lenguaje; ninguna decisión se ejecutó._');

  return out.join('\n');
}
