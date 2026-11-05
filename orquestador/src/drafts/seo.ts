/**
 * Validación SEO determinista del borrador.
 *
 * Nada de esto lo decide el modelo: son comprobaciones de código sobre el HTML
 * final. Si el borrador no pasa, no se crea el artículo.
 */

export type DraftMeta = {
  title: string;
  metaDescription: string;
  slug: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
};

export type MarketScope = {
  /** Host del blog, p. ej. blog.alegra.com */
  host: string;
  /** Prefijo de ruta del mercado, p. ej. /mexico/ */
  pathPrefix: string;
  /**
   * Slug de la URL publicada que se está interviniendo. Si se indica, el slug
   * del borrador TIENE que ser exactamente ese: la URL no se cambia nunca.
   */
  expectedSlug?: string;
};

export type SeoRules = {
  minWords: number;
  minH2: number;
  minSecondary: number;
  minInternalLinks: number;
  maxInternalLinks: number;
  maxComponents: number;
  /**
   * Si el mercado tiene una herramienta verificada, la entrada debe llevar su
   * bloque con botón. Si no la hay, exigirlo obliga al modelo a prometer algo
   * inexistente: es preferible una entrada sin CTA que un enlace roto.
   */
  requiereLeadMagnet: boolean;
};

export const DEFAULT_RULES: SeoRules = {
  minWords: 800,
  minH2: 3,
  minSecondary: 2,
  minInternalLinks: 1,
  maxInternalLinks: 4,
  maxComponents: 10,
  requiereLeadMagnet: true,
};

export type Heading = { level: 1 | 2 | 3; text: string };

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractHeadings(html: string): Heading[] {
  const out: Heading[] = [];
  const re = /<h([123])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out.push({ level: Number(m[1]) as 1 | 2 | 3, text: stripTags(m[2] ?? '') });
  }
  return out;
}

export function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countWords(html: string): number {
  const t = stripTags(html);
  return t === '' ? 0 : t.split(/\s+/).length;
}

export type Link = { href: string; text: string };

export function extractLinks(html: string): Link[] {
  const out: Link[] = [];
  const re = /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    out.push({ href: m[1] ?? '', text: stripTags(m[2] ?? '') });
  }
  return out;
}

/**
 * Marcadores de CONTENEDOR: uno por componente, nunca uno por elemento interno.
 * (Contar `border-radius:50%` daba un componente por cada paso numerado.)
 */
const COMPONENT_MARKERS: Array<[string, string]> = [
  ['display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:14px', 'cards'],
  ['<ol style="list-style:none;', 'steps'],
  ['<figure style="margin:26px 0;overflow-x:auto;">', 'table'],
  ['border-left:5px solid #B0EE44;border-radius:0 13px 13px 0', 'nota'],
  ['background-color:#18283F;padding:20px;border-radius:10px', 'interlink'],
  ['background-color:#eefaf6', 'tip'],
  ['margin:30px 0;text-align:center', 'cta'],
  ['👓 En resumen', 'resumen'],
  ['🔗 Fichas de los productos comparados', 'enlaces'],
];

/** Componentes detectados por tipo. Sirve para decir CUÁLES sobran. */
export function detectComponents(html: string): Record<string, number> {
  const found: Record<string, number> = {};
  for (const [marker, name] of COMPONENT_MARKERS) {
    const n = html.split(marker).length - 1;
    if (n > 0) found[name] = (found[name] ?? 0) + n;
  }
  return found;
}

/**
 * Cuenta los componentes de CUERPO (los 1-3 de la guía: cards, steps, table,
 * nota, tip, interlink, cta).
 *
 * «En resumen» se detecta pero no cuenta: es el cierre del artículo, lo genera
 * el sistema desde el campo `resumen` y no compite con los componentes de
 * lectura.
 */
export function countComponents(html: string): number {
  const found = detectComponents(html);
  // «En resumen» y las fichas de producto los pone el sistema, no el modelo:
  // no compiten con el presupuesto de componentes del artículo.
  return Object.entries(found)
    .filter(([k]) => k !== 'resumen' && k !== 'enlaces')
    .reduce((sum, [, v]) => sum + v, 0);
}

export function describeComponents(html: string): string {
  const found = Object.entries(detectComponents(html)).filter(([k]) => k !== 'resumen' && k !== 'enlaces');
  return found.length > 0 ? found.map(([k, v]) => (v > 1 ? `${k} ×${v}` : k)).join(', ') : 'ninguno';
}

/** Ocurrencias de una frase, sin acentos ni mayúsculas. */
export function countKeyword(html: string, keyword: string): number {
  const body = normalize(stripTags(html));
  const k = normalize(keyword);
  if (k === '' || body === '') return 0;
  let count = 0;
  let idx = body.indexOf(k);
  while (idx !== -1) {
    count += 1;
    idx = body.indexOf(k, idx + k.length);
  }
  return count;
}

export type ValidationResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  metrics: {
    words: number;
    h1: number;
    h2: number;
    h3: number;
    internalLinks: number;
    externalLinks: number;
    components: number;
    primaryOccurrences: number;
    keywordDensity: number;
  };
};

export function validateDraft(
  html: string,
  meta: DraftMeta,
  scope: MarketScope,
  rules: SeoRules = DEFAULT_RULES,
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const headings = extractHeadings(html);
  const links = extractLinks(html);
  const words = countWords(html);

  const h1s = headings.filter((h) => h.level === 1);
  const h2s = headings.filter((h) => h.level === 2);
  const h3s = headings.filter((h) => h.level === 3);

  // --- Título, meta y slug ---
  if (meta.title.length < 40 || meta.title.length > 70) {
    errors.push(`title debe tener entre 40 y 70 caracteres (tiene ${meta.title.length})`);
  }
  if (meta.metaDescription.length < 130 || meta.metaDescription.length > 165) {
    errors.push(`metaDescription debe tener entre 130 y 165 caracteres (tiene ${meta.metaDescription.length})`);
  }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta.slug)) {
    errors.push(`slug inválido: «${meta.slug}» (minúsculas, guiones, sin acentos ni espacios)`);
  }
  // La URL publicada es intocable: si hay slug de referencia, tiene que coincidir.
  if (scope.expectedSlug && meta.slug !== scope.expectedSlug) {
    errors.push(
      `el slug NO puede cambiar: la URL publicada usa «${scope.expectedSlug}» y el borrador propone «${meta.slug}». Corrígelo para que coincidan.`,
    );
  }

  // --- Keyword principal ---
  const pk = normalize(meta.primaryKeyword);
  if (pk === '') errors.push('primaryKeyword vacía');

  if (pk !== '') {
    if (!normalize(meta.title).includes(pk)) errors.push('la keyword principal no aparece en el title');
    if (!normalize(meta.metaDescription).includes(pk)) errors.push('la keyword principal no aparece en la meta description');
    if (h1s.length === 1 && !normalize(h1s[0]!.text).includes(pk)) {
      errors.push('la keyword principal no aparece en el H1');
    }
    // La keyword debe abrir el texto: en la primera frase del primer párrafo,
    // no «en algún lugar de las primeras 150 palabras». El H1 se excluye para
    // no darlo por cumplido con el propio título.
    const cuerpo = stripTags(html.replace(/<h1[\s\S]*?<\/h1>/i, ''));
    const primeraFrase = normalize((cuerpo.trim().split(/(?<=[.!?])\s/)[0] ?? '').slice(0, 400));
    if (!primeraFrase.includes(pk)) {
      errors.push('la keyword principal no aparece en la primera frase del artículo');
    }
    if (!h2s.some((h) => normalize(h.text).includes(pk))) {
      errors.push('ningún H2 contiene la keyword principal');
    }
  }

  // --- Keywords secundarias ---
  if (meta.secondaryKeywords.length < rules.minSecondary) {
    errors.push(`faltan keywords secundarias: mínimo ${rules.minSecondary}`);
  }
  for (const sk of meta.secondaryKeywords) {
    if (countKeyword(html, sk) === 0) errors.push(`la keyword secundaria «${sk}» no aparece en el cuerpo`);
  }

  // --- Estructura de encabezados ---
  if (h1s.length !== 1) errors.push(`debe haber exactamente un H1 (hay ${h1s.length})`);
  if (h2s.length < rules.minH2) errors.push(`debe haber al menos ${rules.minH2} H2 (hay ${h2s.length})`);
  if (headings.length > 0 && headings[0]!.level !== 1) errors.push('el primer encabezado del artículo debe ser el H1');

  const primerH2 = headings.findIndex((h) => h.level === 2);
  const primerH3 = headings.findIndex((h) => h.level === 3);
  if (primerH3 !== -1 && (primerH2 === -1 || primerH3 < primerH2)) {
    errors.push('hay un H3 antes del primer H2: la jerarquía está invertida');
  }

  for (const h of [...h2s, ...h3s]) {
    if (h.text.trim() === '') errors.push('hay un encabezado vacío');
    if (/[.;]$/.test(h.text.trim())) warnings.push(`el encabezado «${h.text}» termina en puntuación`);
  }
  const largos = h2s.filter((h) => h.text.split(/\s+/).length > 12);
  if (largos.length > 0) warnings.push(`${largos.length} H2 con más de 12 palabras`);

  const vistos = new Set<string>();
  let faqHeadings = 0;
  for (const h of h2s) {
    const n = normalize(h.text);
    if (vistos.has(n)) warnings.push(`H2 duplicado: «${h.text}»`);
    vistos.add(n);
    // El campo `faqs` ya genera la sección al final. Si el modelo escribe
    // además la suya, el artículo sale con dos bloques de preguntas.
    if (n.includes('preguntas frecuentes')) faqHeadings += 1;
  }
  if (faqHeadings > 1) {
    errors.push(
      `sección de preguntas frecuentes duplicada (${faqHeadings} bloques). No escribas un H2 de FAQ; usa el campo "faqs".`,
    );
  }

  // --- Enlaces ---
  const internos = links.filter((l) => {
    try {
      const u = new URL(l.href, `https://${scope.host}`);
      return u.host === scope.host && u.pathname.startsWith(scope.pathPrefix);
    } catch {
      return false;
    }
  });
  const externos = links.length - internos.length;

  if (internos.length < rules.minInternalLinks) {
    errors.push(`faltan enlaces internos al mercado: mínimo ${rules.minInternalLinks} (hay ${internos.length})`);
  }
  if (internos.length > rules.maxInternalLinks) {
    warnings.push(`hay ${internos.length} enlaces internos; el máximo recomendado es ${rules.maxInternalLinks}`);
  }
  for (const l of links) {
    if (l.text.trim() === '') errors.push(`enlace sin texto ancla: ${l.href}`);
    if (/^(clic aquí|click aquí|aquí|leer más)$/i.test(l.text.trim())) {
      errors.push(`ancla no descriptiva: «${l.text}»`);
    }
  }

  // --- Extensión y componentes ---
  if (words < rules.minWords) errors.push(`extensión insuficiente: ${words} palabras (mínimo ${rules.minWords})`);

  const componentes = countComponents(html);
  if (componentes === 0) errors.push('no hay ningún componente visual (mínimo 1)');
  if (componentes > rules.maxComponents) {
    errors.push(
      `demasiados componentes: ${componentes} detectados (${describeComponents(html)}); el máximo es ${rules.maxComponents}. Quita ${componentes - rules.maxComponents} y devuelve el JSON completo.`,
    );
  }

  // --- Lead magnet: obligatorio solo si hay una herramienta real que ofrecer ---
  const leadMagnetBlocks = html.split('border-radius:14px;background:#18283F').length - 1;
  if (rules.requiereLeadMagnet && leadMagnetBlocks === 0) {
    errors.push('falta el bloque de lead magnet: el mercado tiene una herramienta y debe ofrecerse con botón');
  }
  if (leadMagnetBlocks > 1) {
    warnings.push(`hay ${leadMagnetBlocks} bloques de lead magnet; conviene uno solo`);
  }
  if (leadMagnetBlocks > 0 && !html.includes('🎁')) {
    errors.push('el bloque de lead magnet no tiene botón de descarga');
  }

  // --- Ficha de datos clave ---
  // Debe existir y estar entre la introducción y el primer H2: es la primera
  // pieza visual del artículo. Sin ella, el texto empieza con un muro de párrafos.
  const fichaPos = html.indexOf('class="ie-num"');
  const h2AntesDeFicha = html.indexOf('<h2');
  if (fichaPos === -1) {
    errors.push('falta la ficha de datos clave: va después de la introducción y antes del primer H2');
  } else {
    if (h2AntesDeFicha !== -1 && fichaPos > h2AntesDeFicha) {
      errors.push('la ficha de datos clave está después del primer H2; debe ir antes');
    }
    const tarjetas = (html.match(/class="big"/g) ?? []).length;
    if (tarjetas < 2 || tarjetas > 4) {
      errors.push(`la ficha debe llevar entre 2 y 4 datos (tiene ${tarjetas})`);
    }
  }

  // --- Promesas de recursos descargables ---
  // Regla del equipo: no se promete un lead magnet que no existe. Si el texto
  // anuncia una descarga, tiene que haber un enlace real en el mismo bloque o
  // en los dos siguientes (el bloque del activo puede estar después).
  const RE_PROMESA =
    /checklist descargable|(?:kit|plantilla|ebook|guía|libro|checklist) (?:descargable|en pdf)|descarga(?:r|te)? (?:el|la|los|las|este|esta|nuestro|nuestra) [^.]{0,40}?(?:gratis|gratuit[oa])/i;
  const RE_RECURSO = /href="[^"]*(?:\/descargables\/|\/herramientas\/|\.pdf)"/i;
  const bloques = html.split(/<\/(?:p|li|div|section)>/i);
  bloques.forEach((b, i) => {
    const t = b.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const m = t.match(RE_PROMESA);
    if (!m) return;
    const ventana = [b, bloques[i + 1] ?? '', bloques[i + 2] ?? ''].join(' ');
    if (!RE_RECURSO.test(ventana)) {
      errors.push(
        `promete un recurso descargable («${m[0].trim()}») pero no hay enlace real a un activo. Sustituye la promesa por una herramienta existente del blog o elimínala.`,
      );
    }
  });

  // --- Repetición forzada de la keyword ---
  const parrafos = html.split(/<\/(?:p|li)>/i).map((b) => b.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  const kw = meta.primaryKeyword.toLowerCase();
  for (const p of parrafos) {
    const veces = p.toLowerCase().split(kw).length - 1;
    if (veces >= 3) {
      warnings.push(`la keyword aparece ${veces} veces en un mismo párrafo: suena forzado, varía la redacción`);
      break;
    }
  }

  // --- Imágenes ---
  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const sinAlt = imgs.filter((i) => !/\balt="[^"]+"/i.test(i));
  if (sinAlt.length > 0) errors.push(`${sinAlt.length} imagen(es) sin alt descriptivo`);

  const ocurrencias = meta.primaryKeyword ? countKeyword(html, meta.primaryKeyword) : 0;
  const densidad = words > 0 ? (ocurrencias / words) * 100 : 0;
  if (densidad > 3) warnings.push(`densidad de la keyword principal alta: ${densidad.toFixed(1)}% (parece relleno)`);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    metrics: {
      words,
      h1: h1s.length,
      h2: h2s.length,
      h3: h3s.length,
      internalLinks: internos.length,
      externalLinks: externos,
      components: componentes,
      primaryOccurrences: ocurrencias,
      keywordDensity: Number(densidad.toFixed(2)),
    },
  };
}
