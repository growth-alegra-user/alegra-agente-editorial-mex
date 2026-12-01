/**
 * Generación de borradores.
 *
 * El modelo escribe; el código decide si el borrador es aceptable. Se permite
 * UNA ronda de corrección con la lista concreta de errores. Si vuelve a fallar,
 * no se crea el artículo y se devuelven los errores tal cual.
 */

import type { Market } from '../core/types.ts';
import type { ScoredAlert } from '../pipeline/alertas.ts';
import { complete, type LlmConfig, type LlmResponse } from '../llm/client.ts';
import { extractJson } from '../llm/brief.ts';
import { ajustarTitulo, ajustarMeta } from './recortes.ts';
import { bloqueTerminologia } from './terminologia.ts';
import { fuentesOficiales } from './html.ts';
import { renderDraft, type DraftContent } from './render.ts';
import { checkCompleteness, classifyShape } from './completeness.ts';
import { esTemaComparativo } from '../jobs/completitud.ts';
import { INSTRUCCIONES_MD, markdownToDraft, parseHybrid } from './markdown.ts';
import { validateDraft, type MarketScope, type SeoRules, DEFAULT_RULES, type ValidationResult, countWords, extractHeadings, countKeyword } from './seo.ts';
import { slugOfUrl } from './plan.ts';

const SYSTEM = `Eres redactor SEO/AEO senior del blog de Inteligencia Empresarial de Alegra.
Escribes para dueños de pyme y emprendedores, NUNCA para contadores.

REGLAS DE CONTENIDO
1. Español neutro del país indicado. Tercera persona, salvo indicación de mercado.
2. Acentuación correcta del español SIEMPRE: «constancia de situación fiscal», no «situacion». Escribir sin tildes no mejora el SEO y sí empeora la lectura. La keyword cuenta igual con o sin tilde.
2. Abre con la consecuencia de NO saber esto (sanción, multa, dinero perdido), no con la definición del concepto.
3. Cada afirmación fiscal o legal debe apoyarse en el dato que se te entrega; no inventes cifras, plazos ni tasas.
4. Nada de relleno, adjetivos vacíos ni frases de cortesía. Frases cortas.
5. Incluye al menos un ejemplo numérico concreto cuando el tema lo permita.
6. Responde a la intención real de búsqueda y a las preguntas del SERP.

REGLAS DE ESTRUCTURA (las verifica un programa, no tú)
- Exactamente un H1.
- El campo "slug" debe ser EXACTAMENTE el slug de la URL existente que se te da. La URL publicada no se modifica nunca.
- La meta description DEBE contener la keyword principal de forma literal. Si no aparece, el validador rechaza el artículo.
- FORMA: declara SIEMPRE "articleType": "satelite" y escribe como mínimo 3 secciones H2, 2 preguntas frecuentes y 1 enlace interno. Usa "pilar" únicamente si vas a entregar 6 secciones H2, 4 preguntas frecuentes y 3 enlaces internos; si declaras pilar con menos, el artículo se rechaza.
- Incluye AL MENOS UN enlace externo a la fuente oficial del tema (organismo fiscal), con su título. Sin ese enlace el artículo no se publica.
- Usa la keyword principal entre 0,5 % y 2,5 % de densidad: ni ausente ni repetida.
- PROHIBIDO prometer descargas, checklists, plantillas o calculadoras que no existan. Solo puedes enlazar una herramienta si se te entrega su URL en el contexto.
- OBLIGATORIO: incluye el campo "funnel" con el valor "TOFU", "MOFU" o "BOFU" según la intención real de búsqueda.
- PÚBLICO: escribe SIEMPRE para el empresario que decide —dueño, CEO, socio—, nunca para el contador ni para el operador administrativo. No digas «tu pyme»; di «tu empresa».
- OBLIGATORIO: incluye un objeto "ficha" con 2 a 4 datos verificables del tema (cifra o fecha + qué significa). Es la primera pieza visual del artículo y el sistema la coloca entre la introducción y el primer H2. Si un dato no se puede citar, no se pone.
- LEAD MAGNET: solo si la petición trae una URL de activo verificado. En ese caso incluye "leadMagnet" (título, descripción, 2-4 viñetas y texto del botón). Si NO trae URL, omite el objeto y no menciones descargas, checklists, plantillas ni calculadoras en el texto.
- Al menos 5 H2; los H3 solo dentro de un H2 y después de él.
- Al menos 2 bloques estructurados en el cuerpo (tabla comparativa, pasos numerados o #TipAlegra): el texto no puede ser párrafos corridos.
- La primera frase del primer párrafo (después del título) debe contener la keyword principal de forma literal.
- La keyword principal debe aparecer en el title, en la meta description, en el H1, en la PRIMERA FRASE del primer párrafo y en al menos un H2.
- Cada keyword secundaria debe aparecer LITERALMENTE al menos una vez en el cuerpo (misma forma, con o sin acentos). Elige 2 o 3 y úsalas de verdad; si no las vas a usar, no las declares.
- 900 a 1200 palabras en total.
- Entre 2 y 10 componentes visuales EN TODO EL ARTÍCULO. Cuenta cada uno: cards, steps, table, nota, tip, interlink, cta y resumen suman igual.
- OBLIGATORIO: al menos DOS tarjetas que estructuren el texto, es decir, dos componentes de tipo "table", "steps", "tip" o "cards" en secciones DISTINTAS. Un artículo sin tarjetas se rechaza.
- OBLIGATORIO: DOS componentes "interlink" apuntando a dos URLS INTERNAS distintas de la lista. Con uno solo el artículo se rechaza. Si tienes que elegir, los interlinks no se sacrifican.
- NO escribas una sección de "Preguntas frecuentes": el sistema la construye al final con el campo "faqs". Escribirla a mano duplica la sección y el artículo se rechaza.

COMPONENTES DISPONIBLES (campo "component" de cada sección, máximo 3 en total)
- {"type":"cards","items":[{"title":"3 a 8 palabras","text":"15 a 45 palabras"}]} → decisiones o comparaciones de 2 a 4 tarjetas.
- {"type":"steps","items":["una acción por paso"]} → procesos.
- {"type":"table","headers":["Concepto","Valor"],"rows":[["dato","cifra"]]} → solo si hay comparación real.
- {"type":"nota","text":"requisito o plazo","sourceUrl":"URL oficial","sourceTitle":"título del documento"} → obligatorio en temas fiscales.
- {"type":"tip","text":"dolor concreto + funcionalidad real de Alegra + resultado"} → solo si Alegra resuelve el problema.
- {"type":"interlink","url":"URL interna del MISMO mercado","title":"ancla descriptiva"} → 1 a 3 por artículo.
- {"type":"cta","text":"texto del botón","url":"URL del recurso"} → descarga o herramienta.
- {"type":"resumen","items":["idea clave"]} → cierre.

PROHIBIDO
- "clic aquí", "leer más" como ancla.
- Prometer funcionalidades que Alegra no tiene en ese país.
- Inventar URLs internas: usa solo las que se te entregan.
- Escribir HTML: tú entregas JSON y el sistema arma el HTML.

Devuelve EXCLUSIVAMENTE un JSON con esta forma:
{
  "title": "45-65 caracteres con la keyword principal",
  "metaDescription": "130-165 caracteres con la keyword principal",
  "slug": "minusculas-con-guiones",
  "primaryKeyword": "keyword principal",
  "secondaryKeywords": ["al menos 2"],
  "articleType": "pilar o satelite",
  "funnel": "TOFU | MOFU | BOFU",
  "h1": "H1 con la keyword principal",
  "intro": ["párrafo 1", "párrafo 2"],
  "ficha": {
    "title": "Lo que hay que saber, en cifras (máximo 70 caracteres)",
    "tag": "Dato clave",
    "items": [
      { "value": "cifra, fecha o dato corto", "label": "qué significa, en una línea", "tone": "aqua" }
    ]
  },
  "sections": [
    { "h2": "H2 que contenga la keyword principal al menos una vez",
      "paragraphs": ["párrafo", "párrafo"],
      "component": { "type": "steps", "items": ["..."] },
      "h3": [ { "text": "H3", "paragraphs": ["párrafo"] } ] }
  ],
  "faqs": [ { "q": "pregunta del SERP", "a": "respuesta directa" } ],
  "resumen": ["idea clave", "idea clave"],
  "leadMagnet": {
    "title": "nombre del recurso descargable",
    "description": "qué es y para qué le sirve, en una frase",
    "bullets": ["qué incluye", "qué incluye"],
    "ctaText": "texto del botón, 3 a 6 palabras"
  }
}`;

export type DraftRequest = {
  market: Market;
  alert: ScoredAlert;
  /**
   * Criterios de revisión del mercado (config/editorial/controles.json).
   * Viajan en el system para que el redactor sepa qué tiene que poder comprobar
   * su texto. No son la norma: la norma se cita solo por la fuente entregada.
   */
  controles?: string;
  /**
   * Ficha de glosario que ya ocupa el slug. No bloquea la creación: se enlaza
   * desde el texto con un ancla natural, como enlace interno.
   */
  fichaGlosario?: { url: string; titulo?: string };
  /** Brief aprobado, si existe: es la fuente principal del ángulo. */
  briefMarkdown?: string;
  /** URLs internas reales del mercado, para no inventarlas. */
  internalUrls: Array<{ url: string; title: string }>;
  /** Fuente oficial con URL real. Sin esto, no se pide el componente `nota`. */
  officialSource?: { url: string; title: string };
  /** Instituciones oficiales del país (SAT, DOF…), solo como contexto. */
  officialSourceNames?: string[];
  /** URL real de descargables del mercado, para el botón del lead magnet. */
  leadMagnetUrl?: string;
  /** Plan de edición obligatorio cuando es una optimización. */
  planTexto?: string;
  leadMagnetTitle?: string;
  leadMagnetDescription?: string;
  /**
   * Artículo publicado que se va a intervenir. Si viene, el borrador debe
   * mejorarlo: conservar sus datos concretos y no encoger.
   */
  baseline?: { title: string; words: number; h2: number; h3: number; excerpt: string };
  rules?: SeoRules;
  /**
   * Páginas de los productos comparados, con URL real (SERP o sitio del
   * mercado). En una comparativa las exige el gate y el modelo no puede
   * inventarlas: las añade el generador como bloque `enlaces`.
   */
  enlacesProductos?: Array<{ url: string; title: string }>;
  /**
   * Instrucción quirúrgica de reparación: solo los bloques que faltan. La
   * escribe el bucle de autorreparación; nunca pide reescribir el artículo.
   */
  correccion?: string;
  /**
   * Esqueleto aprobado en el brief. Si viene, el redactor no elige la
   * estructura: escribe estos H2 en este orden. `keywords` es lo que la puerta
   * va a exigir dentro de cada sección: si no se le dice aquí, se le exige a
   * ciegas (rechazo ve-libro-diario, 2026-11-13).
   */
  outline?: Array<{ h2: string; h3?: string[]; keywords?: string[] }>;
  /**
   * Cómo se llama cada cosa en el país (SFEP en Panamá, CFDI en México) y qué
   * términos de otros mercados están prohibidos.
   */
  terminologia?: { usar: string[]; nunca: string[] };
  /**
   * Llamadas al modelo que hace esta generación. El ciclo de reparación pone 1:
   * el reintento lo decide él, para poder cambiar de alias en el último.
   */
  intentosMaximos?: number;
};

export function marketScope(market: Market): MarketScope {
  return { host: market.host, pathPrefix: market.basePath };
}

/**
 * Prompt del redactor. Se exporta para poder probar que pide lo mismo que mide
 * el validador (una comparativa exige enlaces de producto, no fuente oficial).
 */
export function buildUserPrompt(req: DraftRequest): string {
  const { market, alert } = req;
  const lines: string[] = [];

  lines.push(`MERCADO: ${market.countryCode} · idioma ${market.locale} · tono ${market.tone.person}, ${market.tone.register}`);
  lines.push(`MONEDA: ${market.currency} (${market.currencySymbol})`);
  lines.push('');
  lines.push('TEMA A TRABAJAR');
  lines.push(`- URL existente: ${alert.url}`);
  lines.push(`- Slug obligatorio (NO modificar): ${slugOfUrl(alert.url)}`);
  lines.push(`- Señal detectada: ${alert.kind} (severidad ${alert.severity})`);
  lines.push(`- Datos verificados: CTR ${(alert.current.ctr * 100).toFixed(2)} %, posición ${alert.current.position.toFixed(1)}, `
    + `${alert.current.impressions.toLocaleString('es-MX')} impresiones, ${alert.current.clicks.toLocaleString('es-MX')} clics`);
  if (alert.demand?.volume != null) {
    lines.push(`- Volumen mensual: ${alert.demand.volume.toLocaleString('es-MX')} búsquedas para «${alert.demand.primaryQuery ?? ''}»`);
  }
  if (alert.serp?.paaQuestions?.length) {
    lines.push('- Preguntas reales del SERP (People Also Ask):');
    for (const q of alert.serp.paaQuestions.slice(0, 6)) lines.push(`  · ${q}`);
  }
  if (alert.serp?.topDomains?.length) {
    lines.push(`- Compiten en el top: ${alert.serp.topDomains.join(', ')}`);
  }
  lines.push('');

  if (req.internalUrls.length > 0) {
    lines.push('URLS INTERNAS REALES DE ESTE MERCADO (solo estas se pueden enlazar):');
    for (const u of req.internalUrls.slice(0, 12)) lines.push(`- ${u.url}  →  ${u.title}`);
    lines.push('');
  }

  if (req.officialSourceNames && req.officialSourceNames.length > 0) {
    lines.push(`FUENTES OFICIALES DEL PAÍS (menciona solo la que corresponda): ${req.officialSourceNames.join(', ')}`);
    lines.push('');
  }

  if (req.officialSource) {
    lines.push(`FUENTE OFICIAL PARA LA NOTA: ${req.officialSource.title} — ${req.officialSource.url}`);
    lines.push('');
  } else {
    lines.push('NO uses el componente "nota": no hay URL oficial verificada para citar.');
    lines.push('');
  }

  if (req.baseline) {
    lines.push('ARTÍCULO PUBLICADO QUE SE VA A INTERVENIR (hay que MEJORARLO, no reemplazarlo por algo más pobre)');
    lines.push(`- Título actual: ${req.baseline.title}`);
    lines.push(`- Extensión actual: ${req.baseline.words} palabras · ${req.baseline.h2} H2 · ${req.baseline.h3} H3`);
    lines.push('- REGLA DURA: el nuevo texto no puede tener menos palabras que el actual, ni menos secciones H2.');
    lines.push('- Conserva TODOS los datos concretos que ya tiene (procedimientos, vías, requisitos, excepciones). Si el artículo actual explica algo específico, el nuevo también debe explicarlo.');
    lines.push('- Fragmento del artículo actual para no perder información:');
    lines.push(req.baseline.excerpt);
    lines.push('');
  }

  // Terminología del país: el modelo escribe «CFDI» en Panamá si no se le dice,
  // y el evaluador lo rechaza. Va antes del brief porque manda más.
  const bloqueTerm = bloqueTerminologia(req.terminologia, market.countryCode);
  if (bloqueTerm) {
    lines.push(bloqueTerm);
    lines.push('');
  }

  if (req.briefMarkdown) {
    lines.push('BRIEF APROBADO (sigue este ángulo y esta estructura):');
    lines.push(req.briefMarkdown.slice(0, 6000));
    lines.push('');
  }

  // El término ya tiene una ficha de glosario. No es una fuente ni un duplicado:
  // es un enlace interno que conviene dar desde el primer bloque donde aparezca.
  if (req.fichaGlosario) {
    lines.push('FICHA DE GLOSARIO DEL MISMO TÉRMINO (enlázala, es interna):');
    lines.push(`- ${req.fichaGlosario.titulo ? `«${req.fichaGlosario.titulo}» · ` : ''}${req.fichaGlosario.url}`);
    lines.push('- Enlázala una sola vez, en el primer párrafo donde aparezca el término, con un ancla descriptiva.');
    lines.push('- No la pongas en el índice ni en la lista de fuentes oficiales: es un enlace interno, no una fuente.');
    lines.push('');
  }

  // El esqueleto del brief no es una sugerencia: es el contrato de estructura y
  // el evaluador comprueba H2 por H2 que se cumplió.
  if (req.outline && req.outline.length > 0) {
    lines.push('CONTRATO DE ESTRUCTURA (del brief aprobado, no se negocia):');
    req.outline.forEach((o, i) => {
      lines.push(`${i + 1}. H2 «${o.h2}»`);
      for (const h3 of o.h3 ?? []) lines.push(`   · H3 «${h3}»`);
      // Se exige dentro de la sección: si no se dice aquí, se pide a ciegas.
      for (const k of o.keywords ?? []) lines.push(`   · Debe mencionar: «${k}»`);
    });
    lines.push('- Escribe esos H2 con esas palabras, en ese orden y sin añadir otros H2.');
    lines.push('- Cada H2 lleva al menos dos párrafos; los H3 van dentro de su sección.');
    lines.push('- Puedes ajustar artículos y preposiciones, pero no cambiar el tema de la sección.');
    lines.push('');
  }

  // En una comparativa la evidencia son las páginas de los productos, no un
  // portal oficial del ramo (que además no existe). Si el prompt pide fuente
  // oficial y la matriz pide enlaces de producto, el artículo falla siempre.
  const tema = `${alert.demand?.primaryQuery ?? ''} ${slugOfUrl(alert.url)}`;
  if (esTemaComparativo(tema)) {
    lines.push('TIPO DE CONTENIDO: COMPARATIVA (lo verifica el gate de completitud)');
    lines.push('- Compara dos o más productos o servicios; NO es una guía fiscal.');
    lines.push('- OBLIGATORIO: una tabla comparativa con criterios explícitos (precio, funciones, soporte, país).');
    lines.push('- OBLIGATORIO: explica los criterios y recomienda por escenario (a quién le conviene cada uno).');
    lines.push('- Las fichas con los enlaces a las páginas de cada producto LAS AÑADE EL SISTEMA con URLs reales: no escribas enlaces externos ni inventes URLs.');
    lines.push('- NO busques ni cites una fuente oficial del Estado: en una comparativa de software esa fuente no existe y no se exige.');
    lines.push('');
  }

  if (req.correccion) {
    lines.push(req.correccion);
    lines.push('');
  }

  lines.push('Escribe el artículo completo siguiendo el contrato JSON.');
  return lines.join('\n');
}

/** Dos intentos: cada reintento cuesta ~13.000 tokens y el diagnóstico ya dice
 * si el fallo era recuperable (JSON cortado, campo ausente) o no. */
export const MAX_INTENTOS_REDACCION = 2;

export type DraftResult = {
  ok: boolean;
  content?: DraftContent;
  html?: string;
  validation?: ValidationResult;
  attempts: number;
  error?: string;
  llm: LlmResponse[];
};

function isDraftContent(raw: unknown): raw is DraftContent {
  if (typeof raw !== 'object' || raw === null) return false;
  const o = raw as Record<string, unknown>;
  return (
    typeof o.title === 'string' &&
    typeof o.metaDescription === 'string' &&
    typeof o.slug === 'string' &&
    typeof o.primaryKeyword === 'string' &&
    Array.isArray(o.secondaryKeywords) &&
    typeof o.h1 === 'string' &&
    Array.isArray(o.intro) &&
    Array.isArray(o.sections) &&
    Array.isArray(o.faqs)
  );
}

export async function generateDraft(
  cfg: LlmConfig,
  req: DraftRequest,
  completer: typeof complete = complete,
): Promise<DraftResult> {
  const rules = { ...(req.rules ?? DEFAULT_RULES), requiereLeadMagnet: Boolean(req.leadMagnetUrl) };
  // El slug de la URL publicada es la referencia obligatoria: la URL no cambia.
  const scope: MarketScope = { ...marketScope(req.market), expectedSlug: slugOfUrl(req.alert.url) };
  const llmCalls: LlmResponse[] = [];

  // Con EDITORIAL_FORMATO=md el modelo entrega Markdown con marcadores: la
  // salida baja a la tercera parte y un corte a medias no pierde lo escrito.
  const formatoMd = (process.env.EDITORIAL_FORMATO ?? '').toLowerCase() === 'md';
  let user = buildUserPrompt(req);
  if (req.planTexto && req.planTexto.trim().length > 0) {
    user = `${user}
${req.planTexto}`;
  }
  if (formatoMd) user = `${user}\n${INSTRUCCIONES_MD}`;
  let ultimoError = '';
  // El bucle de reparación del ciclo manda 1: el reintento lo decide él y el
  // último intento cambia de alias. Con más de 1 se multiplican las llamadas
  // (2 internas × 3 externas) y se paga el artículo tres veces.
  const maxIntentos = Math.max(1, req.intentosMaximos ?? MAX_INTENTOS_REDACCION);
  let ultimoContenido: DraftContent | undefined;
  let ultimoHtml: string | undefined;
  let ultimaValidacion: ValidationResult | undefined;

  for (let intento = 1; intento <= maxIntentos; intento += 1) {
    // El alias de este gateway razona antes de escribir: con un techo bajo se
    // gasta todo el presupuesto pensando y devuelve el JSON cortado o vacío
    // (finish=length). El techo debe cubrir razonamiento + artículo.
    const t0 = Date.now();
    console.log(`  intento ${intento}/${maxIntentos} · pidiendo el artículo al modelo…`);
    const latido = setInterval(() => {
      console.log(`  · esperando al modelo (${Math.round((Date.now() - t0) / 1000)} s)`);
    }, 20000);

    let res;
    try {
      res = await completer(cfg, {
        system: req.controles ? `${SYSTEM}\n\n${req.controles}` : SYSTEM,
        user,
        level: (process.env.EDITORIAL_RAZONAMIENTO as 'none' | 'low' | 'high' | undefined) ?? 'low',
        json: true,
        temperature: 0.4,
        // El techo cubre razonamiento + artículo. Con 14.000 el modelo agotó el
        // presupuesto pensando y no escribió nada: se paga y no queda artículo.
        etiqueta: 'articulo',
        maxTokens: 24000,
      });
    } finally {
      clearInterval(latido);
    }
    console.log(`  respuesta en ${Math.round((Date.now() - t0) / 1000)} s`);
    llmCalls.push(res);
    console.log(
      `  llamada ${intento}: ${cfg.alias} · entrada ${res.usage?.promptTokens ?? 0} · salida ${res.usage?.completionTokens ?? 0}` +
        (res.usage?.reasoningTokens ? ` · razonamiento ${res.usage.reasoningTokens}` : ''),
    );

    if (!res.ok) return { ok: false, attempts: intento, error: res.error, llm: llmCalls };

    // Si se agotó el techo, reintentar con el mismo límite vuelve a pagar lo
    // mismo para nada: se detiene y se avisa.
    if (res.finishReason === 'length') {
      return {
        ok: false,
        attempts: intento,
        error: `se agotó el techo de tokens (${res.usage?.completionTokens ?? '?'} de salida, razonamiento ${res.usage?.reasoningTokens ?? '?'}). No se reintenta con el mismo límite: se paga dos veces por nada.`,
        llm: llmCalls,
      };
    }

    const hybrid = formatoMd ? parseHybrid(res.text ?? '') : null;
    const parsed = hybrid ? markdownToDraft(hybrid.meta, hybrid.body) : extractJson(res.text);
    if (!isDraftContent(parsed)) {
      // Sin esto, «no devolvió la estructura esperada» no dice nada: puede ser
      // JSON cortado por el límite de tokens, markdown alrededor, o un campo
      // obligatorio ausente. Se registra lo que haga falta para distinguirlo.
      const t = res.text ?? '';
      const claves =
        parsed && typeof parsed === 'object' ? Object.keys(parsed as object).join(',') : typeof parsed;
      console.log(
        `  respuesta no válida · finish=${res.finishReason ?? '?'} · ${t.length} caracteres · claves: [${claves.slice(0, 200)}]`,
      );
      console.log(`  final de la respuesta: ${t.slice(-160).replace(/\s+/g, ' ')}`);
      ultimoError =
        `el modelo no devolvió la estructura esperada (finish=${res.finishReason ?? '?'}, ${t.length} caracteres, claves: ${claves.slice(0, 120)})`;
      user = `${buildUserPrompt(req)}\n\nCORRECCIÓN OBLIGATORIA: la respuesta anterior no fue JSON válido con la forma pedida. Devuelve solo el objeto JSON.`;
      continue;
    }

    // Solo se declaran las keywords secundarias que el texto usa de verdad.
    // Se mide con la MISMA función que usa el validador: si se midiera distinto,
    // el artículo se rechazaría por keywords que el propio texto sí contiene.
    const provisional = renderDraft(parsed, {});
    const usadas = (parsed.secondaryKeywords ?? []).filter((k) => countKeyword(provisional, k) > 0);
    const descartadas = (parsed.secondaryKeywords ?? []).filter((k) => !usadas.includes(k));
    if (descartadas.length > 0 && usadas.length >= 2) {
      console.log(`  keywords secundarias no usadas, se descartan del contrato: ${descartadas.join(', ')}`);
      parsed.secondaryKeywords = usadas;
    }

    // Saneado previo: el modelo a veces escribe la sección de FAQ a mano (el
    // sistema ya la construye desde "faqs") o añade componentes de más. Se
    // corrige antes de validar en vez de rechazar un artículo que se puede
    // arreglar solo.
    const faqManual = parsed.sections.filter((s) => /preguntas frecuentes|faq/i.test(s.h2));
    if (faqManual.length > 0) {
      console.log(`  se quita la sección de FAQ escrita a mano: ${faqManual.map((s) => s.h2).join(', ')}`);
      parsed.sections = parsed.sections.filter((s) => !faqManual.includes(s));
    }
    const conComponente = parsed.sections.filter((s) => s.component);
    if (conComponente.length > rules.maxComponents) {
      // Se conservan las tarjetas que estructuran (tabla, pasos, tip, cards) y
      // se descartan primero los extras de menor valor.
      const valor = (t: string) => (['table', 'steps', 'tip', 'cards'].includes(t) ? 0 : 1);
      const sobrantes = [...conComponente]
        .sort((a, b) => valor(b.component!.type) - valor(a.component!.type))
        .slice(0, conComponente.length - rules.maxComponents);
      console.log(`  se quitan ${sobrantes.length} componente(s) de más: ${sobrantes.map((s) => s.component!.type).join(', ')}`);
      for (const s of sobrantes) delete s.component;
    }

    // Si el modelo declara pilar pero la pieza tiene estructura de satélite, se
    // reclasifica: rechazarla por un rótulo deja fuera un artículo correcto.
    if (parsed.articleType === 'pilar' && (parsed.sections.length < 7 || parsed.faqs.length < 5)) {
      console.log(`  forma: declarada pilar, estructura de satélite (${parsed.sections.length} secciones, ${parsed.faqs.length} FAQ) → se reclasifica`);
      parsed.articleType = 'satelite';
    }

    // Enlaces internos: si faltan, se añaden desde la lista que ya se le dio al
    // modelo. Son URLs reales del mercado, así que el arreglo es determinista y
    // no inventa nada. Sin esto la corrida fallaba una y otra vez por un enlace.
    const minimoInterlinks = classifyShape(parsed).shape === 'pilar' ? 3 : 2;
    const yaUsadas = new Set(
      parsed.sections
        .map((s) => (s.component?.type === 'interlink' ? s.component.url : ''))
        .filter((u) => u.length > 0),
    );
    let faltan = minimoInterlinks - yaUsadas.size;
    const libres = (req.internalUrls ?? []).filter((u) => !yaUsadas.has(u.url));
    for (const s of parsed.sections) {
      if (faltan <= 0) break;
      if (s.component || libres.length === 0) continue;
      const u = libres.shift()!;
      s.component = { type: 'interlink', url: u.url, title: u.title };
      faltan -= 1;
    }
    if (faltan < minimoInterlinks - 0 && yaUsadas.size < minimoInterlinks) {
      console.log(`  enlaces internos: ${yaUsadas.size} del modelo + añadidos desde la lista (mínimo ${minimoInterlinks})`);
    }

    // El activo de conversión no se inventa: la herramienta existe en el catálogo
    // del mercado. Si el modelo lo omitió, se completa con los datos reales.
    if (req.leadMagnetUrl && !parsed.leadMagnet) {
      console.log('  lead magnet: el modelo lo omitió; se completa con la herramienta del catálogo');
      parsed.leadMagnet = {
        title: req.leadMagnetTitle ?? 'Herramienta de Alegra',
        description: req.leadMagnetDescription ?? 'Descárgala y aplícala en tu empresa.',
        bullets: [],
        ctaText: 'Descargar la herramienta',
      };
    }

    // Comparativa: las fichas de los productos las añade el sistema con URLs
    // reales (SERP o sitio del mercado). El modelo tiene prohibido inventar
    // enlaces externos y el gate las exige como MUST_COVER, así que sin este
    // bloque el artículo fallaría siempre por algo que el modelo no produce.
    if ((req.enlacesProductos?.length ?? 0) > 0 && !parsed.sections.some((s) => s.component?.type === 'enlaces')) {
      const items = req.enlacesProductos!;
      const conTabla = parsed.sections.find((s) => s.component?.type === 'table');
      if (conTabla) {
        conTabla.extra = [...(conTabla.extra ?? []), { type: 'enlaces', items }];
      } else {
        const libre = parsed.sections.find((s) => !s.component) ?? parsed.sections.at(-1);
        if (libre && !libre.component) libre.component = { type: 'enlaces', items };
        else if (libre) libre.extra = [...(libre.extra ?? []), { type: 'enlaces', items }];
      }
      console.log(`  comparativa: se añaden ${items.length} ficha(s) de producto con URL real`);
    }

    let html = renderDraft(parsed, { ...(req.leadMagnetUrl ? { leadMagnetUrl: req.leadMagnetUrl } : {}) });

    // Fuente oficial: si se verificó (HTTP 200) y el texto no la enlaza, la añade
    // el sistema. Pedírselo al modelo no funciona: la matriz de una guía fiscal
    // la exige como bloqueante y él no incluye enlaces externos porque se le
    // prohíbe inventarlos.
    if (req.officialSource && !html.includes(req.officialSource.url)) {
      html += `
${fuentesOficiales([{ url: req.officialSource.url, title: req.officialSource.title }])}`;
      console.log('  fuente oficial: añadida por el sistema (el modelo no la enlazó)');
    }
    // Si tras el saneado siguen faltando enlaces internos (todas las secciones ya
    // tienen su tarjeta), se añade un cierre «Sigue leyendo» con URLs reales del
    // mercado. Es lo que haría un editor, y cumple el mínimo sin inventar nada.
    const enlaces = () => (html.match(/href="https:\/\/blog\.alegra\.com[^"]*"/g) ?? []).length;
    if (enlaces() < minimoInterlinks && (req.internalUrls?.length ?? 0) > 0) {
      const yaEnlazadas = new Set([...html.matchAll(/href="(https:\/\/blog\.alegra\.com[^"]*)"/g)].map((m) => m[1]));
      const porAnadir = req.internalUrls.filter((u) => !yaEnlazadas.has(u.url)).slice(0, minimoInterlinks - enlaces());
      if (porAnadir.length > 0) {
        console.log(`  enlaces internos: se añade «Sigue leyendo» con ${porAnadir.length}`);
        html += `\n<p><strong>Sigue leyendo:</strong> ${porAnadir.map((u) => `<a href="${u.url}">${u.title}</a>`).join(' · ')}.</p>`;
      }
    }
    // ── Recorte determinista de medidas, antes de validar ────────────────────
    // Un título de 68 caracteres o una meta de 170 no merecen una regeneración
    // completa (miles de tokens) para resolver un problema de conteo. Se
    // recortan por palabra aquí, sin modelo; el validador de abajo recibe ya el
    // texto dentro del rango. Nunca se alarga ni se pierde la keyword: si el
    // recorte se la llevaría, `recortes.ts` devuelve el original y decide el
    // validador.
    {
      const c = parsed as { title?: unknown; metaDescription?: unknown; primaryKeyword?: unknown };
      const kw = typeof c.primaryKeyword === 'string' ? c.primaryKeyword : '';
      if (typeof c.title === 'string') {
        const t = ajustarTitulo(c.title, kw);
        if (t !== c.title) {
          console.log(`  título recortado sin modelo: ${c.title.length} → ${t.length} caracteres`);
          c.title = t;
        }
      }
      if (typeof c.metaDescription === 'string') {
        const m = ajustarMeta(c.metaDescription, kw);
        if (m !== c.metaDescription) {
          console.log(`  meta recortada sin modelo: ${c.metaDescription.length} → ${m.length} caracteres`);
          c.metaDescription = m;
        }
      }
    }
    const validation = validateDraft(html, parsed, scope, rules);
    ultimoContenido = parsed;
    ultimoHtml = html;
    ultimaValidacion = validation;

    // Completitud: se exige por estructura según la forma (pilar o satélite),
    // no por número de caracteres. El conteo se informa, no decide.
    const comp = checkCompleteness(parsed, html, { requiereLeadMagnet: Boolean(req.leadMagnetUrl) });
    for (const m of comp.missing) validation.errors.push(`completitud (${comp.shape}): ${m}`);
    // Sin esta línea los errores quedaban en la lista pero `ok` seguía en true:
    // el modelo nunca recibía la corrección y el borrador incompleto pasaba.
    validation.ok = validation.errors.length === 0;

    // Una intervención no puede dejar el artículo peor que como estaba.
    if (req.baseline) {
      const palabras = countWords(html);
      const h2 = extractHeadings(html).filter((h) => h.level === 2).length;
      if (palabras < req.baseline.words) {
        validation.errors.push(
          `la intervención encoge el artículo: ${palabras} palabras frente a ${req.baseline.words} publicadas. Amplía, no recortes.`,
        );
      }
      if (h2 < req.baseline.h2) {
        validation.errors.push(
          `la intervención pierde secciones: ${h2} H2 frente a ${req.baseline.h2} publicados.`,
        );
      }
      validation.ok = validation.errors.length === 0;
    }

    if (validation.ok) {
      return { ok: true, content: parsed, html, validation, attempts: intento, llm: llmCalls };
    }

    ultimoError = validation.errors.join(' | ');
    user = `${buildUserPrompt(req)}

CORRECCIÓN OBLIGATORIA. El borrador anterior no pasó la validación con estos errores:
- ${validation.errors.join('\n- ')}

Cómo corregir:
1. Si una keyword secundaria no aparece en el cuerpo, úsala literalmente en un párrafo o elimínala de "secondaryKeywords" (dejando al menos 2). No la dejes declarada sin usar.
1b. Si el error dice que la keyword no está en la meta description, reescribe "metaDescription" para que la contenga de forma literal, sin pasar de 155 caracteres.
1c. Respeta las medidas: "title" entre 45 y 65 caracteres; "metaDescription" entre 130 y 165. Recorta o amplía sin perder la keyword.
2. Si sobran componentes, elimina los que no aporten valor. El interlink y la nota fiscal tienen prioridad.
3. Si falta un enlace interno, añade el componente interlink con una URL de la lista.
3b. Si faltan tarjetas que estructuren el texto, añade "component" a secciones que no lo tengan: 'table' con al menos dos filas, 'steps' con al menos tres pasos, o 'tip'. Cada tarjeta va en una sección DISTINTA y no sustituye a los párrafos.
4. Si el texto se queda corto, desarrolla las secciones existentes: añade un párrafo de al menos 60 palabras en las dos secciones más flojas hasta pasar de 900 palabras. No añadas secciones de relleno.
5. Si el error dice que faltan secciones para la forma declarada, añade H2 con intención propia (no relleno) hasta cumplir, o declara "articleType": "satelite" si la cobertura real es de una consulta concreta.
6. Si faltan enlaces internos, añade el componente interlink con URLs reales de la lista hasta llegar al mínimo de la forma.

Devuelve el JSON completo, corregido.`;
  }

  // Se devuelve también el último artículo, aunque no haya pasado: el ciclo de
  // reparación necesita evaluarlo y, si se agotan los intentos, queda el HTML
  // para guardarlo como borrador en vez de perder lo escrito.
  return {
    ok: false,
    attempts: maxIntentos,
    error: ultimoError,
    ...(ultimoContenido ? { content: ultimoContenido } : {}),
    ...(ultimoHtml ? { html: ultimoHtml } : {}),
    ...(ultimaValidacion ? { validation: ultimaValidacion } : {}),
    llm: llmCalls,
  };
}

/**
 * Reparación quirúrgica: pide SOLO las secciones que faltan.
 *
 * El bucle de reparación pedía «el artículo completo con la corrección
 * integrada»: cada intento volvía a escribir 3.000 palabras (~20.000 tokens de
 * salida, más el brief y los controles de entrada) y tres intentos costaban el
 * artículo entero otra vez. Lo que suele faltar son una o dos secciones del
 * plan; devolver solo eso baja la factura a la tercera parte y el artículo
 * anterior no se toca.
 *
 * No sustituye al generador completo: el ciclo lo intenta primero y, si no
 * consigue añadir nada, pide el artículo entero como antes.
 */
export type SeccionReparada = { titulo: string; html: string };
export type ResultadoSecciones = { ok: boolean; secciones: SeccionReparada[]; error?: string; llm: LlmResponse[] };

const SYSTEM_SECCIONES = `Eres redactor SEO/AEO senior del blog de Inteligencia Empresarial de Alegra.
Escribes SOLO las secciones nuevas que se te piden, para añadirlas a un artículo que ya existe.

REGLAS
1. Español neutro del mercado indicado, con tildes correctas siempre.
2. Cada sección empieza por <h2> y trae 2 a 4 párrafos, o una tabla <table> cuando el tema lo pida.
3. No repitas los títulos que ya existen: te doy la lista.
4. No inventes cifras, plazos ni tasas. Si no tienes el dato, explica el procedimiento y di dónde se consulta.
5. Nada de markdown, comentarios ni bloques de código: SOLO el objeto JSON.`;

/** Quita vallas de código y espacios de una sección devuelta por el modelo. */
const limpiarSeccion = (html: string): string =>
  html
    .replace(/^\s*```[a-z]*\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();

export async function repararSecciones(
  cfg: LlmConfig,
  e: {
    mercado: string;
    consulta: string;
    controles?: string;
    /** H2 que ya tiene el artículo: no se repiten. */
    existentes: string[];
    /** Lo que falta, en texto legible. */
    faltantes: string[];
    maxTokens?: number;
    completer?: typeof complete;
  },
): Promise<ResultadoSecciones> {
  const system = e.controles ? `${SYSTEM_SECCIONES}\n\n${e.controles}` : SYSTEM_SECCIONES;
  const user = [
    `Mercado: ${e.mercado}`,
    `Consulta objetivo: «${e.consulta}»`,
    '',
    'Secciones que YA existen (no las repitas):',
    ...(e.existentes.length > 0 ? e.existentes.map((h) => `- ${h}`) : ['- (ninguna)']),
    '',
    'Falta cubrir:',
    ...e.faltantes.map((f) => `- ${f}`),
    '',
    'Devuelve {"secciones":[{"titulo":"…","html":"<h2>…</h2>…"}]} con una sección por cada punto que falte.',
    'Si un punto ya está cubierto por el artículo, no lo devuelvas.',
  ].join('\n');

  const res = await (e.completer ?? complete)(cfg, {
    system,
    user,
    json: true,
    temperature: 0.4,
    // Reparar no exige razonar como redactar: con el techo del artículo se paga
    // razonamiento que no cambia el texto.
    level: (process.env.EDITORIAL_RAZONAMIENTO_REPARACION as 'none' | 'low' | 'high' | undefined) ?? 'low',
    etiqueta: 'reparacion',
    maxTokens: e.maxTokens ?? 8000,
  });
  if (!res.ok) return { ok: false, secciones: [], error: res.error, llm: [res] };

  const crudo = extractJson(res.text ?? '');
  const lista = Array.isArray((crudo as { secciones?: unknown } | null)?.secciones)
    ? ((crudo as { secciones: unknown[] }).secciones)
    : [];
  const secciones: SeccionReparada[] = [];
  for (const s of lista) {
    const o = s as { titulo?: unknown; html?: unknown };
    if (typeof o?.html !== 'string' || !/<h2/i.test(o.html)) continue;
    const html = limpiarSeccion(o.html);
    if (html.length < 200) continue;
    secciones.push({ titulo: typeof o.titulo === 'string' ? o.titulo : '', html });
  }
  return {
    ok: secciones.length > 0,
    secciones,
    ...(secciones.length === 0 ? { error: 'el modelo no devolvió secciones utilizables' } : {}),
    llm: [res],
  };
}
