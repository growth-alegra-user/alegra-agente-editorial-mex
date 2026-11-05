/**
 * Evaluación de un artículo: las puertas que antes vivían sueltas dentro de
 * `scripts/ciclo.ts`, en una sola función.
 *
 * Se extrajo por dos razones concretas:
 *  - el bucle de autorreparación necesita volver a evaluar cada intento con
 *    exactamente el mismo criterio, sin duplicar la lógica ni desincronizarse;
 *  - se puede probar sin correr el ciclo completo ni gastar tokens.
 *
 * Son dos puertas separadas, no un promedio: SEO (76 puntos tipo Rank Math) y
 * completitud por tipo de contenido. Un 95 de SEO sin un MUST_COVER no publica.
 */

import { revisarHtml, type IntegridadHtml } from './integridad.ts';
import {
  DEFAULT_RULES,
  countComponents,
  countWords,
  extractHeadings,
  extractLinks,
  validateDraft,
  type MarketScope,
  type SeoRules,
  type ValidationResult,
} from './seo.ts';
import { checkCompleteness, type CompletenessResult } from './completeness.ts';
import { bloqueantesDe, esAprobado, puntuarSeo, type PuntajeSeo } from './rankmath-score.ts';
import {
  aeoEstructural,
  clasificarTipoEditorial,
  gateCompletitud,
  matrizCobertura,
  type ResultadoAeo,
  type ResultadoCompletitud,
  type TipoEditorial,
} from '../jobs/completitud.ts';
import type { DraftContent } from './render.ts';
import type { Falta } from './autorreparacion.ts';

export type OpcionesEvaluacion = {
  /** Mercado, para elegir la matriz de completitud. */
  market: string;
  /** Host y prefijo del blog: el slug de una URL publicada no puede cambiar. */
  scope: MarketScope;
  /**
   * Contenido estructurado del modelo. Hace falta para lo que no se puede
   * deducir del HTML (el contrato de forma) y para la paridad de Rank Math.
   * Sin él se evalúa solo lo que se mide sobre el HTML.
   */
  contenido?: DraftContent;
  reglas?: SeoRules;
  minimoSeo?: number;
  /** Fuerza el tipo editorial; si no viene, se clasifica con las señales. */
  tipo?: TipoEditorial;
  /** Consulta, keyword y slug: de aquí sale el tipo cuando no se fuerza. */
  senalesTipo?: string[];
  /** Fichas de producto exigidas en una comparativa (según las URLs reales). */
  minProductos?: number;
  requiereLeadMagnet?: boolean;
};

export type Evaluacion = {
  ok: boolean;
  /** Errores técnicos y de SEO: lo que el modelo tiene que corregir en el texto. */
  errores: string[];
  avisos: string[];
  /** Bloqueantes primero: es la lista que consume la instrucción de reparación. */
  faltantes: Falta[];
  tipo: TipoEditorial;
  integridad: IntegridadHtml;
  tecnica: ValidationResult;
  forma: CompletenessResult | null;
  completitud: ResultadoCompletitud;
  aeo: ResultadoAeo;
  seo: PuntajeSeo | null;
};

const PESO_NIVEL: Record<string, number> = {
  MUST_COVER: 0,
  SHOULD_COVER: 1,
  CONDITIONAL: 2,
  OUT_OF_SCOPE: 3,
};

/** Métricas que se pueden medir sin el contrato del modelo. */
function metricasDeHtml(html: string): ValidationResult {
  const headings = extractHeadings(html);
  const links = extractLinks(html);
  return {
    ok: true,
    errors: [],
    warnings: [],
    metrics: {
      words: countWords(html),
      h1: headings.filter((h) => h.level === 1).length,
      h2: headings.filter((h) => h.level === 2).length,
      h3: headings.filter((h) => h.level === 3).length,
      internalLinks: links.filter((l) => /blog\.alegra\.com/i.test(l.href)).length,
      externalLinks: links.filter((l) => !/blog\.alegra\.com/i.test(l.href)).length,
      components: countComponents(html),
      primaryOccurrences: 0,
      keywordDensity: 0,
    },
  };
}

/**
 * Evalúa un artículo y dice si puede publicarse. No lanza nunca: devuelve el
 * diagnóstico completo para que el llamador decida reparar o detenerse.
 */
export function evaluarArticulo(html: string, o: OpcionesEvaluacion): Evaluacion {
  const errores: string[] = [];
  const avisos: string[] = [];
  const reglas: SeoRules =
    o.requiereLeadMagnet === undefined ? (o.reglas ?? DEFAULT_RULES) : { ...(o.reglas ?? DEFAULT_RULES), requiereLeadMagnet: o.requiereLeadMagnet };
  const minimoSeo = o.minimoSeo ?? 76;
  const tipo = o.tipo ?? clasificarTipoEditorial(o.senalesTipo ?? []);
  const matriz = matrizCobertura(tipo, o.market, { ...(o.minProductos !== undefined ? { minProductos: o.minProductos } : {}) });

  // 1. HTML íntegro: un bloque sin cerrar rompe el tema entero del sitio.
  const integridad = revisarHtml(html);
  for (const p of integridad.problemas) errores.push(`integridad HTML: ${p}`);

  // 2. Contrato del artículo (título, meta, keyword, forma, componentes).
  const tecnica = o.contenido ? validateDraft(html, o.contenido, o.scope, reglas) : metricasDeHtml(html);
  errores.push(...tecnica.errors);
  avisos.push(...tecnica.warnings);

  // 3. Completitud por tipo de contenido: es su propia puerta.
  const forma = o.contenido
    ? checkCompleteness(o.contenido, html, { requiereLeadMagnet: reglas.requiereLeadMagnet })
    : null;
  for (const m of forma?.missing ?? []) errores.push(`completitud (${forma?.shape ?? 'n/d'}): ${m}`);
  const completitud = gateCompletitud(html, matriz);

  // 4. AEO estructural (medido sin motores) y paridad de Rank Math.
  const aeo = aeoEstructural(html);
  const seo = o.contenido
    ? puntuarSeo({
        html,
        title: o.contenido.title,
        metaDescription: o.contenido.metaDescription,
        slug: o.contenido.slug,
        primaryKeyword: o.contenido.primaryKeyword,
        secondaryKeywords: o.contenido.secondaryKeywords ?? [],
        palabras: tecnica.metrics.words,
        tieneImagen: true,
      })
    : null;
  if (seo && !esAprobado(seo, minimoSeo)) {
    errores.push(
      `puntuación SEO ${seo.total}/100 por debajo del mínimo ${minimoSeo}. Falla: ${seo.fallidos.map((f) => f.id).join(', ')}`,
    );
  }

  // 5. Lista accionable para la reparación: primero lo que bloquea publicar.
  const faltantes: Falta[] = [
    ...completitud.faltantes.map((f) => ({ id: f.id, nivel: f.nivel, descripcion: f.descripcion })),
    ...tecnica.errors.map((e) => ({ id: 'validacion_tecnica', nivel: 'MUST_COVER', descripcion: e })),
    ...(seo && !esAprobado(seo, minimoSeo)
      ? [
          {
            id: 'seo_score',
            nivel: 'MUST_COVER',
            descripcion: (() => {
              const bloqueantes = bloqueantesDe(seo);
              const detalle = bloqueantes.length > 0
                ? `bloqueante: ${bloqueantes.map((f) => `${f.id} (${f.detalle})`).join(', ')}`
                : `falla ${seo.fallidos.map((f) => f.id).join(', ')}`;
              return `puntuación SEO ${seo.total}/100 (mínimo ${minimoSeo}); ${detalle}`;
            })(),
          },
        ]
      : []),
  ].sort((a, b) => (PESO_NIVEL[a.nivel] ?? 9) - (PESO_NIVEL[b.nivel] ?? 9));

  const ok = errores.length === 0 && completitud.aprobado && integridad.ok;

  return { ok, errores, avisos, faltantes, tipo, integridad, tecnica, forma, completitud, aeo, seo };
}

/** Resumen de una línea para el log de la corrida. */
export function resumenEvaluacion(e: Evaluacion): string {
  const peso = e.faltantes.filter((f) => f.nivel === 'MUST_COVER').length;
  return e.ok
    ? 'PASA'
    : `NO PASA · ${peso} bloqueante(s): ${e.faltantes.filter((f) => f.nivel === 'MUST_COVER').map((f) => f.id).slice(0, 6).join(', ')}`;
}
