/**
 * Puntuación de calidad tipo Rank Math, calculada por nosotros.
 *
 * Rank Math no expone su puntuación por la API: `updateSeoScore` escribe y la
 * meta del post no la publica. Así que no se lee su número: se replican sus
 * comprobaciones principales sobre el HTML final y se exige un mínimo antes de
 * publicar. Cada punto se puede auditar.
 */

export type Chequeo = { id: string; ok: boolean; puntos: number; detalle: string };

export type PuntajeSeo = {
  total: number;
  maximo: number;
  porcentaje: number;
  chequeos: Chequeo[];
  fallidos: Chequeo[];
  /**
   * Densidad de la keyword principal. Va aparte de los chequeos porque es la
   * única forma de decirle al redactor qué hacer: «densidad 3,4 %» no se
   * corrige sin saber cuántas apariciones sobran y cuál es el máximo.
   */
  densidad: { apariciones: number; palabras: number; porcentaje: number; minimo: number; maximo: number };
};

export type EntradaPuntaje = {
  html: string;
  title: string;
  metaDescription: string;
  slug: string;
  /** El slug no se puede elegir (restauración): no se puntúa la keyword en la URL. */
  slugFijo?: boolean;
  primaryKeyword: string;
  secondaryKeywords: string[];
  /** Palabras del cuerpo. */
  palabras: number;
  /** Si la entrada lleva imagen destacada. */
  tieneImagen?: boolean;
};

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9áéíóúñ\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const contiene = (texto: string, clave: string): boolean => norm(texto).includes(norm(clave));

const textoPlano = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Pesos suman 100. */
export function puntuarSeo(e: EntradaPuntaje): PuntajeSeo {
  const clave = e.primaryKeyword.trim();
  const cuerpo = textoPlano(e.html);
  const h2 = [...e.html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => textoPlano(m[1] ?? ''));
  const h3 = [...e.html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) => textoPlano(m[1] ?? ''));
  const parrafos = [...e.html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => textoPlano(m[1] ?? ''));
  const enlacesInternos = (e.html.match(/href="https:\/\/blog\.alegra\.com[^"]*"/gi) ?? []).length;
  const enlacesExternos = (e.html.match(/href="https?:\/\/(?!blog\.alegra\.com)[^"]*"/gi) ?? []).length;
  const imagenes = [...e.html.matchAll(/<img[^>]*>/gi)].map((m) => m[0]);
  const conAlt = imagenes.filter((i) => /alt="[^"]+"/i.test(i)).length;
  const tablas = (e.html.match(/<table/gi) ?? []).length;
  const listas = (e.html.match(/<(ul|ol)/gi) ?? []).length;

  const apariciones = clave ? (norm(cuerpo).match(new RegExp(norm(clave).replace(/ /g, '\\s+'), 'g')) ?? []).length : 0;
  const densidad = e.palabras > 0 ? (apariciones * (clave.split(/\s+/).length || 1) * 100) / e.palabras : 0;

  const c = (id: string, ok: boolean, puntos: number, detalle: string): Chequeo => ({ id, ok, puntos: ok ? puntos : 0, detalle });
  const chequeos: Chequeo[] = [
    c('keyword_titulo', clave ? contiene(e.title, clave) : false, 10, `«${clave}» en el título`),
    c('keyword_meta', clave ? contiene(e.metaDescription, clave) : false, 8, `«${clave}» en la meta descripción`),
    // En una restauración el slug lo fija la URL que ya tenía historial: pedirle a
  // la keyword que esté ahí sería pedir que se cambie la URL, que es justo lo que
  // no se puede hacer.
  c('keyword_url', clave && !e.slugFijo ? contiene(e.slug.replace(/-/g, ' '), clave) : true, 6, `«${clave}» en el slug`),
    c('keyword_primer_parrafo', clave ? contiene(parrafos[0] ?? '', clave) : false, 8, `«${clave}» en el primer párrafo`),
    c('keyword_subtitulo', clave ? h2.some((h) => contiene(h, clave)) : false, 6, `«${clave}» en algún H2`),
    c('densidad', densidad >= 0.5 && densidad <= 2.5, 6, `densidad ${densidad.toFixed(2)} % (0,5-2,5)`),
    c('titulo_longitud', e.title.length >= 40 && e.title.length <= 70, 8, `título ${e.title.length} caracteres (40-70)`),
    c('meta_longitud', e.metaDescription.length >= 120 && e.metaDescription.length <= 165, 8, `meta ${e.metaDescription.length} caracteres (120-165)`),
    c('longitud', e.palabras >= 900, 10, `${e.palabras} palabras (mínimo 900)`),
    c('h2_suficientes', h2.length >= 3, 8, `${h2.length} H2 (mínimo 3)`),
    c('h3_presentes', h3.length >= 1, 4, `${h3.length} H3`),
    c('enlaces_internos', enlacesInternos >= 2, 8, `${enlacesInternos} enlaces internos (mínimo 2)`),
    c('enlaces_externos', enlacesExternos >= 1, 4, `${enlacesExternos} enlaces externos`),
    c('imagenes_alt', imagenes.length === 0 ? true : conAlt === imagenes.length, 4, `${conAlt}/${imagenes.length} imágenes con alt`),
    c('estructura_visual', tablas + listas >= 1, 4, `${tablas} tablas y ${listas} listas`),
    c('secundarias', e.secondaryKeywords.filter((k) => contiene(cuerpo, k)).length >= Math.min(2, e.secondaryKeywords.length || 2), 4, 'keywords secundarias presentes en el cuerpo'),
    c('imagen_destacada', e.tieneImagen !== false, 4, 'imagen destacada asignada'),
  ];

  const total = chequeos.reduce((a, x) => a + x.puntos, 0);
  const maximo = chequeos.reduce((a, x) => a + (x.ok ? x.puntos : x.puntos || 0), 0);
  const posibles = 100;
  const porPalabra = clave.split(/\s+/).filter(Boolean).length || 1;
  return {
    total,
    maximo: posibles,
    porcentaje: Math.round((total / posibles) * 100),
    chequeos,
    fallidos: chequeos.filter((x) => !x.ok),
    densidad: {
      apariciones,
      palabras: e.palabras,
      porcentaje: densidad,
      minimo: 0.5,
      maximo: Math.floor(((e.palabras * 2.5) / 100) / porPalabra),
    },
  };
}

/**
 * Chequeos que bloquean por sí solos aunque el total supere el mínimo.
 *
 * Solo entran los que NINGUNA otra puerta mide. Título, meta, keyword y
 * longitudes ya son errores de `validateDraft`; repetirlos aquí crearía un
 * segundo camino de fallo para el mismo defecto. La densidad, en cambio, el
 * validador del artículo la trata como **aviso** (>3 %) y este score como rango
 * (0,5-2,5 %): sin esta lista, un artículo con 5 % de densidad se publicaba con
 * «104/100 · OK» y la línea «falla: densidad» justo debajo.
 */
export const BLOQUEANTES: ReadonlySet<string> = new Set(['densidad']);

export const bloqueantesDe = (p: PuntajeSeo): Chequeo[] => p.fallidos.filter((f) => BLOQUEANTES.has(f.id));

/** Una nota alta no es una puerta: el mínimo y los bloqueantes mandan. */
export const esAprobado = (p: PuntajeSeo, minimo = 76): boolean => p.total >= minimo && bloqueantesDe(p).length === 0;
