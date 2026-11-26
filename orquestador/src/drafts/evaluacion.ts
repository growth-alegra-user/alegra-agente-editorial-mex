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
import { terminosAjenos } from './terminologia.ts';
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
import { evaluarPuertas } from './puertas.ts';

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
  /** El slug lo fija la URL existente (restauración): no se exige la keyword en la URL. */
  slugFijo?: boolean;
  /** Fichas de producto exigidas en una comparativa (según las URLs reales). */
  minProductos?: number;
  requiereLeadMagnet?: boolean;
  /**
   * Esqueleto aprobado en el brief. Si viene, sus H2 son obligatorios: el brief
   * dejó de ser una sugerencia y pasa a ser el contrato de estructura.
   */
  outline?: OutlineBrief[];
  /**
   * Terminología del país. Si un artículo de Panamá habla de CFDI o del SAT, es
   * un error de mercado y bloquea: el lector local lo nota de inmediato.
   */
  terminologia?: { usar: string[]; nunca: string[] };
  /**
   * Puertas de la etapa 5: respuesta directa, keyword en el H1, H1 distinto del
   * meta título, un solo H1, tabla o cálculo y fuente externa. Se activan desde
   * el ciclo; por defecto no, para no cambiar el comportamiento de los tests.
   */
  puertas?: boolean;
  /** Consulta que justificó la pieza nueva (ver EntradaPuertas). */
  consultaObjetivo?: string;
  /**
   * Dominios que cuentan como fuente oficial en este mercado (los del catálogo).
   * Sin esto la puerta usaba una lista fija que rechazaba los portales que el
   * propio catálogo entrega: `www.gob.mx`, `css.gob.pa`, `www.saren.gob.ve`.
   */
  dominiosOficiales?: string[];
  /**
   * El catálogo del mercado no cubre el tema: en una guía de concepto o de
   * sector la fuente oficial pasa a recomendada en lugar de bloquear. En temas
   * fiscales, de plazos, de trámite o de cálculo no cambia nada.
   */
  fuenteOficialOpcional?: boolean;
};

/** Esqueleto aprobado en el brief: el artículo debe respetar sus H2. */
export type OutlineBrief = { h2: string; h3?: string[]; keywords?: string[] };

/**
 * ¿El artículo respeta el esqueleto del brief?
 *
 * Se compara por las palabras significativas del H2 y no carácter a carácter: el
 * redactor puede ajustar artículos o preposiciones sin salirse del contrato. Un
 * H2 que no aparece es una sección que el brief pidió y nadie escribió.
 */
export function coberturaOutline(html: string, outline: OutlineBrief[]): { cubiertos: string[]; faltan: string[] } {
  // Sin acentos y sin signos: cada caracter fuera del rango ASCII util pasa a
  // espacio antes de comparar.
  const norm = (t: string): string =>
    t
      .toLowerCase()
      .split('')
      .map((c) => {
        const code = c.charCodeAt(0);
        return code >= 0x300 && code <= 0x36f ? '' : c;
      })
      .join('')
      .replace(/[^a-z0-9 ]/g, ' ')
      .replace(/  +/g, ' ')
      .trim();
  const palabras = (t: string): string[] => norm(t).split(' ').filter((w) => w.length > 3);
  const h2s = extractHeadings(html).filter((h) => h.level === 2).map((h) => palabras(h.text));
  const cubiertos: string[] = [];
  const faltan: string[] = [];
  for (const o of outline) {
    const buscadas = palabras(o.h2);
    // Se compara por palabras significativas y no por la frase exacta: el
    // redactor puede ajustar artículos y preposiciones sin salirse del tema.
    const hay = h2s.some((t) => {
      if (buscadas.length === 0) return false;
      const comunes = buscadas.filter((w) => t.includes(w)).length;
      return comunes >= 2 && comunes / buscadas.length >= 0.6;
    });
    (hay ? cubiertos : faltan).push(o.h2);
  }
  return { cubiertos, faltan };
}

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
  const matriz = matrizCobertura(tipo, o.market, {
    ...(o.minProductos !== undefined ? { minProductos: o.minProductos } : {}),
    ...(o.dominiosOficiales ? { dominiosOficiales: o.dominiosOficiales } : {}),
    ...(o.fuenteOficialOpcional ? { fuenteOficialOpcional: true } : {}),
  });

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

  // 2.b Terminología del país: el error más probable de un modelo entrenado en
  // México, y el más caro.
  const ajenos = o.terminologia ? terminosAjenos(html, o.terminologia.nunca) : [];
  for (const t of ajenos) errores.push(`término de otro país: «${t}» no se usa en este mercado`);

  // 3.b Esqueleto del brief: las secciones que el brief pidió y nadie escribió
  // son tan bloqueantes como un dato obligatorio ausente. Se exige solo cuando el
  // brief trae un outline real (tres o más H2): con menos no hay contrato.
  const cobertura = o.outline && o.outline.length >= 3 ? coberturaOutline(html, o.outline) : null;

  // 3.c Puertas de la etapa 5: lo que se puede medir no lo decide el modelo.
  const puertas =
    o.puertas && o.contenido
      ? evaluarPuertas({
          html,
          h1: o.contenido.h1,
          metaTitulo: o.contenido.title,
          ...(o.contenido.metaDescription ? { metaDescripcion: o.contenido.metaDescription } : {}),
          keyword: o.contenido.primaryKeyword,
          ...(o.consultaObjetivo ? { consultaObjetivo: o.consultaObjetivo } : {}),
          secundarias: o.contenido.secondaryKeywords,
          ...(o.fuenteOficialOpcional ? { fuenteExternaOpcional: true } : {}),
          ...(o.outline && o.outline.some((x) => (x.keywords ?? []).length > 0)
            ? { asignaciones: o.outline.map((x) => ({ h2: x.h2, keywords: x.keywords ?? [] })).filter((x) => x.keywords.length > 0) }
            : {}),
        })
      : null;
  for (const b of puertas?.bloqueantes ?? []) errores.push(`puerta: ${b}`);
  for (const a of puertas?.avisos ?? []) avisos.push(`puerta: ${a}`);
  for (const h2 of cobertura?.faltan ?? []) errores.push(`falta la sección que pidió el brief: «${h2}»`);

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
        ...(o.slugFijo ? { slugFijo: true } : {}),
      })
    : null;
  if (seo && !esAprobado(seo, minimoSeo)) {
    // Antes decía «98/100 por debajo del mínimo 76», que es imposible: una nota
    // alta no pasa cuando un chequeo bloqueante falla. El mensaje tiene que
    // nombrar la causa real, o la reparación persigue el número equivocado.
    const bloquean = bloqueantesDe(seo).map((b) => b.id);
    const causa =
      seo.total < minimoSeo
        ? `puntuación SEO ${seo.total}/100 por debajo del mínimo ${minimoSeo}`
        : `puntuación SEO ${seo.total}/100 con bloqueante: ${bloquean.join(', ')}`;
    errores.push(`${causa}. Falla: ${seo.fallidos.map((f) => f.id).join(', ')}`);
  }

  // 5. Lista accionable para la reparación: primero lo que bloquea publicar.
  const faltantes: Falta[] = [
    ...completitud.faltantes.map((f) => ({ id: f.id, nivel: f.nivel, descripcion: f.descripcion })),
    ...ajenos.map((t) => ({
      id: 'terminologia_pais',
      nivel: 'MUST_COVER' as const,
      descripcion: `quita «${t}» y usa el término del país (el artículo se publica con la terminología local)`,
    })),
    ...(cobertura?.faltan ?? []).map((h2) => ({
      id: 'outline_brief',
      nivel: 'MUST_COVER' as const,
      descripcion: `falta la sección «${h2}» que pidió el brief; añádela con ese H2 exacto y su contenido`,
    })),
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
              // «densidad 3,4 % (0,5-2,5)» no dice qué hacer. El redactor necesita
              // el número: cuántas apariciones sobran y cuál es el máximo.
              const d = seo.densidad;
              const sobra = d.apariciones - d.maximo;
              const aritmetica =
                bloqueantes.some((b) => b.id === 'densidad') && sobra > 0
                  ? ` → quita ${sobra} aparición(es) de «${o.contenido?.primaryKeyword ?? ''}»: hoy hay ${d.apariciones} y el máximo es ${d.maximo} en ${d.palabras} palabras. Sustitúyelas por «el documento», «este comprobante» o el nombre completo del concepto, no las borres dejando huecos`
                  : '';
              return `puntuación SEO ${seo.total}/100 (mínimo ${minimoSeo}); ${detalle}${aritmetica}`;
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
  if (e.ok) return 'PASA';
  // Una corrida llegó a decir «NO PASA · 0 bloqueante(s) · 0 requisito(s)» y no
  // había forma de saber por qué. Todo motivo que tumba la publicación se nombra.
  const causas: string[] = [];
  const must = e.faltantes.filter((f) => f.nivel === 'MUST_COVER').map((f) => f.id);
  if (must.length > 0) causas.push(`${must.length} bloqueante(s): ${must.slice(0, 6).join(', ')}`);
  const bloqueo = e.seo ? bloqueantesDe(e.seo).map((b) => b.id) : [];
  if (bloqueo.length > 0) causas.push(`SEO ${e.seo?.total}/100 con bloqueante: ${bloqueo.join(', ')}`);
  if (!e.integridad.ok) causas.push(`HTML: ${e.integridad.problemas.slice(0, 2).join('; ')}`);
  if (e.errores.length > 0) causas.push(`error(es): ${e.errores.slice(0, 3).join('; ')}`);
  if (!e.completitud.aprobado) causas.push(`completitud ${e.completitud.estado}`);
  return `NO PASA · ${causas.join(' · ') || 'sin motivo declarado'}`;
}
