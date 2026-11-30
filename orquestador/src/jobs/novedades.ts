/**
 * Radar de novedades oficiales por mercado.
 *
 * Responde a una pregunta que Search Console no puede: «¿la autoridad cambió
 * algo que deje mal un dato ya publicado?». La respuesta NO decide por su cuenta:
 * produce un `override` (dato incorrecto con fuente oficial y cambio concreto),
 * que es la única vía del selector para intervenir una página aunque su CTR sea
 * sano.
 *
 * Reglas duras:
 *  - Solo dominios oficiales del mercado (lista blanca en config/novedades).
 *  - Sin fuente legible no se inventa: el mercado se declara inactivo y sigue
 *    trabajando con Search Console.
 *  - El dato tiene que aparecer en el texto de la novedad; si el modelo se lo
 *    inventa, se descarta. La confianza tiene que ser alta.
 *  - Coste acotado: máximo N candidatas y N llamadas al modelo por corrida/día.
 *  - Lo confirmado se guarda y se vuelve a aplicar hasta que la página se
 *    interviene o el aviso caduca: una novedad del lunes no se pierde el martes.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { normalizarUrl } from '../core/urls.ts';
import { guardedFetch } from '../connectors/guard.ts';
import { tokens } from './coverage.ts';
import type { OverrideExactitud, PerfilUrl } from './seleccion.ts';

export type TipoFuente = 'rss' | 'wp' | 'gobmx' | 'html' | 'dof-dias' | 'gaceta-dias' | 'asamblea-ve' | 'listado';

export type FuenteNovedad = {
  nombre: string;
  url: string;
  tipo: TipoFuente;
  /** `dof-dias` / `gaceta-dias`: cuántos días hacia atrás se recorren. */
  dias?: number;
  /** `gaceta-dias`: número de legislatura (LXVI = 66). Cambia cada tres años. */
  legislatura?: number;
};

export type ConfigNovedades = {
  activo: boolean;
  motivo?: string;
  /** Dominios que pueden respaldar un override. */
  dominios: string[];
  maxPorDia?: number;
  maxDias?: number;
  maxLlamadas?: number;
  fuentes: FuenteNovedad[];
  /**
   * Temas que este mercado NO trabaja nunca. Es un regex aplicado sobre el texto
   * de la novedad antes de cualquier análisis: en Venezuela, nómina y gestión
   * laboral están excluidas por instrucción editorial del proyecto.
   */
  excluir?: string;
};

export type Novedad = {
  fuente: string;
  titulo: string;
  resumen: string;
  url: string;
  /** ISO (YYYY-MM-DD) o null si la fuente no lo declara. */
  fecha: string | null;
};

export type PaginaCandidata = {
  url: string;
  titulo: string;
  /** Encabezados y primeras líneas del artículo vivo, para que el modelo compare. */
  extracto: string;
};

export type RespuestaNovedad = {
  ok: boolean;
  /** URL de la página afectada, o null si la novedad no toca a ninguna. */
  pagina: string | null;
  /** El dato concreto que quedó mal (cifra, plazo, requisito). */
  dato: string;
  /** Cita LITERAL de la frase del artículo que quedó incorrecta. */
  frase: string;
  /** El cambio mínimo necesario en el artículo. */
  cambio: string;
  confianza: 'alta' | 'media' | 'baja';
  motivo?: string;
  usage?: { promptTokens?: number; completionTokens?: number; reasoningTokens?: number };
  error?: string;
};

export type OverrideGuardado = {
  url: string;
  dato: string;
  cambio: string;
  fuente: string;
  fuenteNombre: string;
  fechaNovedad: string | null;
  confirmadoEn: string;
};

/**
 * Novedad oficial que no tiene ninguna página que la cubra: no hay nada que
 * corregir, hay que escribir. Es el hueco editorial con fuente, sin esperar a
 * que Search Console muestre demanda.
 */
export type CreacionNovedad = {
  consulta: string;
  titulo: string;
  motivo: string;
  fuente: string;
  fuenteNombre: string;
  fechaNovedad: string | null;
  confirmadoEn: string;
  usado?: boolean;
};

export type CacheNovedades = {
  vistos: Record<string, { fecha: string; resultado: 'override' | 'creacion' | 'sin-efecto' | 'sin-pagina' }>;
  overrides: Record<string, OverrideGuardado>;
  creaciones: Record<string, CreacionNovedad>;
};

/**
 * Entrada manual: una línea JSON por novedad (`{url, texto, fecha?}`).
 *
 * Es el canal para mercados cuya autoridad no se deja leer (Venezuela) o para
 * una providencia que alguien del equipo ya vio. No relaja ninguna compuerta:
 * el enlace tiene que ser oficial y el modelo sigue decidiendo si contradice lo
 * publicado.
 */
export function leerManual(ruta: string): Novedad[] {
  let crudo: string;
  try {
    crudo = readFileSync(ruta, 'utf8');
  } catch {
    return [];
  }
  const salida: Novedad[] = [];
  for (const linea of crudo.split(/\r?\n/)) {
    const t = linea.trim();
    if (t === '' || t.startsWith('#')) continue;
    let fila: { url?: string; texto?: string; fecha?: string; fuente?: string };
    try {
      fila = JSON.parse(t) as typeof fila;
    } catch {
      continue;
    }
    const url = (fila.url ?? '').trim();
    const texto = (fila.texto ?? '').trim();
    if (url === '' || texto === '') continue;
    const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    salida.push({
      fuente: fila.fuente ?? 'Entrada manual',
      titulo: (lineas[0] ?? texto).slice(0, 200),
      resumen: lineas.slice(1).join(' ').slice(0, 1500),
      url,
      // La fecha de publicación la firma la autoridad, no el formulario: poner
      // «hoy» hacía que una entrada registrada con el reloj del servidor un día
      // por delante se descartara como «del futuro» y desapareciera en silencio.
      // Sin fecha, la ventana no la filtra (y el radar la evalúa igual).
      fecha: (fila.fecha ?? '').trim() || null,
    });
  }
  return salida;
}

export type Aplicada = OverrideGuardado;

export type ResultadoRadar = {
  activo: boolean;
  motivo: string;
  revisadas: number;
  candidatas: number;
  aplicadas: Aplicada[];
  /** Huecos editoriales con fuente: no hay página que cubra la novedad. */
  creaciones: CreacionNovedad[];
  /**
   * La ley dice algo y ya tenemos una pieza del tema: hay que avisar y revisar si
   * la pieza lo refleja. No se escribe nada por esto; se pone a la vista.
   */
  revisiones: Array<{ url: string; titulo: string; fuente: string; fecha?: string; consulta?: string }>;
  descartadas: string[];
  uso: { entrada: number; salida: number; llamadas: number };
};

const DIAS_VIGENCIA_OVERRIDE = 60;

const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const ENTIDADES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&nbsp;': ' ',
  '&aacute;': 'á',
  '&eacute;': 'é',
  '&iacute;': 'í',
  '&oacute;': 'ó',
  '&uacute;': 'ú',
  '&ntilde;': 'ñ',
  '&Aacute;': 'Á',
  '&Eacute;': 'É',
  '&Iacute;': 'Í',
  '&Oacute;': 'Ó',
  '&Uacute;': 'Ú',
  '&Ntilde;': 'Ñ',
};

export function limpiarHtml(t: string): string {
  let s = t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)));
  s = s.replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
  for (const [k, v] of Object.entries(ENTIDADES)) s = s.split(k).join(v);
  return s.replace(/\s+/g, ' ').trim();
}

/** dd/mm/yyyy (DOF) o ISO. Devuelve YYYY-MM-DD o null. */
export function aIso(fecha: string | null | undefined): string | null {
  if (!fecha) return null;
  const t = fecha.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(t);
  if (dmy) return `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
  return null;
}

const decodificar = (buffer: ArrayBuffer, contentType: string | null): string => {
  const bytes = new Uint8Array(buffer);
  const latin = /iso-8859-1|windows-1252/i.test(contentType ?? '');
  return new TextDecoder(latin ? 'iso-8859-1' : 'utf-8').decode(bytes);
};

/** RSS 2.0: título, enlace, descripción y fecha. */
export function parsearRss(xml: string, fuente: string): Novedad[] {
  const salida: Novedad[] = [];
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  for (const item of items) {
    const tituloCrudo = limpiarHtml(/(?:<title>)([\s\S]*?)(?:<\/title>)/i.exec(item)?.[1] ?? '');
    const resumen = limpiarHtml(/(?:<description>)([\s\S]*?)(?:<\/description>)/i.exec(item)?.[1] ?? '');
    const link = limpiarHtml(/(?:<link>)([\s\S]*?)(?:<\/link>)/i.exec(item)?.[1] ?? '');
    const fecha = aIso(
      /(?:<valueDate>|<pubDate>)([\s\S]*?)(?:<\/valueDate>|<\/pubDate>)/i.exec(item)?.[1] ?? '',
    );
    if (!tituloCrudo) continue;
    // En el sumario del DOF el <title> es solo la dependencia («SECRETARIA DE
    // MARINA») y el título real de la nota vive en la descripción. Sin esto, el
    // filtro lee «ley» o «concesión» de un addendum y propone artículos que no
    // existen.
    const esDependencia = /^[A-ZÁÉÍÓÚÑ0-9 ,.()-]{8,}$/.test(tituloCrudo);
    const titulo = esDependencia && resumen ? resumen.slice(0, 200) : tituloCrudo;
    salida.push({ fuente, titulo, resumen, url: link, fecha });
  }
  return salida;
}

/** WordPress REST: `[{date, link, title:{rendered}, excerpt:{rendered}}]`. */
export function parsearWp(json: string, fuente: string): Novedad[] {
  let filas: unknown;
  try {
    filas = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(filas)) return [];
  const salida: Novedad[] = [];
  for (const f of filas) {
    const x = f as { date?: string; link?: string; title?: { rendered?: string }; excerpt?: { rendered?: string } };
    const titulo = limpiarHtml(x.title?.rendered ?? '');
    if (!titulo) continue;
    salida.push({
      fuente,
      titulo,
      resumen: limpiarHtml(x.excerpt?.rendered ?? ''),
      url: x.link ?? '',
      fecha: aIso(x.date),
    });
  }
  return salida;
}

/**
 * gob.mx (SAT): el listado llega dentro de un script como HTML escapado
 * (`\\"` y `\\/`). Se desescapa y se leen `<time datetime>` + `<h2>` + enlace.
 */
export function parsearGobMx(html: string, fuente: string): Novedad[] {
  const plano = html.replace(/\\"/g, '"').replace(/\\\//g, '/');
  const salida: Novedad[] = [];
  const re =
    /<time\s+datetime="([^"]+)"[\s\S]{0,400}?<h2>([\s\S]*?)<\/h2>[\s\S]{0,400}?<a[^>]+href="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(plano)) !== null) {
    const titulo = limpiarHtml(m[2] ?? '');
    if (!titulo) continue;
    const link = m[3]!.startsWith('http') ? m[3]! : `https://www.gob.mx${m[3]!}`;
    salida.push({ fuente, titulo, resumen: '', url: link, fecha: aIso(m[1]) });
  }
  return salida;
}

/** HTML genérico: artículos con h2/h3 y su enlace. Devuelve [] si no hay listado. */
export function parsearHtml(html: string, fuente: string): Novedad[] {
  const salida: Novedad[] = [];
  const re = /<article\b[\s\S]*?<h[23][^>]*>([\s\S]*?)<\/h[23]>[\s\S]*?<a[^>]+href="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const titulo = limpiarHtml(m[1] ?? '');
    if (!titulo) continue;
    salida.push({ fuente, titulo, resumen: '', url: m[2]!, fecha: null });
  }
  return salida;
}

/**
 * Sumario de un día concreto del DOF (`index.php?year=&month=&day=`).
 *
 * El `sumario.xml` solo trae el día en que se consulta: si la reforma se publica
 * el viernes y el ciclo corre el lunes, no la ve. Esta página sí, y el título de
 * cada nota viene en el texto del enlace.
 */
export function parsearDofDia(html: string, fuente: string): Novedad[] {
  const salida: Novedad[] = [];
  const re = /<a[^>]+href="\/nota_detalle\.php\?codigo=(\d+)&(?:amp;)?fecha=([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const vistos = new Set<string>();
  for (const m of html.matchAll(re)) {
    const codigo = m[1] ?? '';
    const fechaCruda = (m[2] ?? '').replace(/&amp;/g, '&');
    const titulo = limpiarHtml(m[3] ?? '');
    if (!codigo || !titulo || vistos.has(codigo)) continue;
    vistos.add(codigo);
    const url = `https://dof.gob.mx/nota_detalle.php?codigo=${codigo}&fecha=${fechaCruda}`;
    salida.push({ fuente, titulo, resumen: titulo, url, fecha: aIso(fechaCruda) });
  }
  return salida;
}

/**
 * Gaceta Parlamentaria (Cámara de Diputados): el índice del día, con una entrada
 * por documento. Es la fuente que avisa de una reforma ANTES de que se publique
 * en el DOF: el dictamen aprobado sale aquí semanas antes que la ley.
 */
export function parsearGacetaParlamentaria(html: string, fuente: string, fechaIso: string | null, urlBase: string): Novedad[] {
  const salida: Novedad[] = [];
  const re = /<a[^>]*class="Indice"[^>]*href="#([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const vistos = new Set<string>();
  for (const m of html.matchAll(re)) {
    const ancla = m[1] ?? '';
    const texto = limpiarHtml(m[2] ?? '');
    if (!ancla || texto.length < 20 || vistos.has(ancla)) continue;
    vistos.add(ancla);
    salida.push({ fuente, titulo: texto.slice(0, 200), resumen: texto, url: `${urlBase}#${ancla}`, fecha: fechaIso });
  }
  return salida;
}

/**
 * Noticias de la Asamblea Nacional (Venezuela). Es la única fuente venezolana
 * legible: el SENIAT responde 403 y la Gaceta Oficial no expone listado. Una ley
 * sancionada aparece aquí el día que se aprueba, y la Gaceta la publica después.
 */
export function parsearAsambleaVe(html: string, fuente: string): Novedad[] {
  const salida: Novedad[] = [];
  const re =
    /<a[^>]+href="(https:\/\/www\.asambleanacional\.gob\.ve\/noticias\/[^"]+)"[^>]*>\s*<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]{0,600}?<small>\s*Fecha:\s*([0-9]{1,2}\/[0-9]{1,2}\/[0-9]{4})/gi;
  const vistos = new Set<string>();
  for (const m of html.matchAll(re)) {
    const url = m[1] ?? '';
    const titulo = limpiarHtml(m[2] ?? '');
    const fecha = aIso(m[3] ?? '');
    if (!url || !titulo || vistos.has(url)) continue;
    vistos.add(url);
    salida.push({ fuente, titulo: titulo.slice(0, 200), resumen: titulo, url, fecha });
  }
  return salida;
}

/**
 * Listado genérico: enlaces con texto largo, resueltos contra la URL de la fuente.
 * Sirve para portales institucionales sin RSS ni API (FCCPV, SAPI, CIIP). Es
 * deliberadamente permisivo: el filtro fiscal y el de dominio recortan después,
 * y lo que sobrevive pasa por el modelo, que es el que decide.
 */
export function parsearListado(html: string, fuente: string, baseUrl: string): Novedad[] {
  const salida: Novedad[] = [];
  const re = /<a[^>]+href="([^"#]+)"[^>]*>([\s\S]{25,260}?)<\/a>/gi;
  const vistos = new Set<string>();
  for (const m of html.matchAll(re)) {
    const href = (m[1] ?? '').trim();
    const texto = limpiarHtml(m[2] ?? '');
    if (!href || texto.length < 25 || /^(javascript|mailto|tel):/i.test(href)) continue;
    let url: string;
    try {
      url = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    if (url === baseUrl || vistos.has(url)) continue;
    vistos.add(url);
    salida.push({ fuente, titulo: texto.slice(0, 200), resumen: texto, url, fecha: null });
  }
  return salida.slice(0, 60);
}

export function parsearFuente(tipo: TipoFuente, cuerpo: string, fuente: string): Novedad[] {
  switch (tipo) {
    case 'rss':
      return parsearRss(cuerpo, fuente);
    case 'wp':
      return parsearWp(cuerpo, fuente);
    case 'gobmx':
      return parsearGobMx(cuerpo, fuente);
    case 'html':
      return parsearHtml(cuerpo, fuente);
    case 'dof-dias':
      return parsearDofDia(cuerpo, fuente);
    case 'asamblea-ve':
      return parsearAsambleaVe(cuerpo, fuente);
    case 'gaceta-dias':
      return parsearGacetaParlamentaria(cuerpo, fuente, null, '');
    case 'listado':
      return []; // necesita la URL base: se parsea en el bucle con parsearListado
  }
}

// Señales de que la nota le importa a una pyme: impuestos, facturación, trámites
// fiscales, contabilidad o nómina. «Ley», «decreto», «resolución» y «plazo» NO
// cuentan por sí solos: con ellos entraban convenios marítimos y circulares de
// compras, y el radar gastaba el modelo en notas que no tocan al blog.
const SENALES_FISCALES =
  /(impuesto|tribut|fiscal|factur|cfdi|constancia|homoclave|\brfc\b|r[eé]gimen(?:es)? fiscal(?:es)?|resico|declaraci|retenci|\biva\b|\bisr\b|contribuyente|\bsat\b|\bdgi\b|itbms|seniat|\brif\b|\bruc\b|comprobante|contabilidad|n[oó]mina|comercio exterior|aduan|arancel|exoner)/i;

/** ¿La novedad habla de algo fiscal/normativo, o es una nota de oficina móvil? */
export function esRelevante(n: Novedad): boolean {
  return SENALES_FISCALES.test(norm(`${n.titulo} ${n.resumen}`));
}

/**
 * ¿Cae en un tema excluido de este mercado? Se aplica antes que la relevancia:
 * un artículo sobre nómina no debe ni evaluarse. Sin patrones, no excluye nada.
 */
export function esTemaExcluido(n: Novedad, patron?: string): boolean {
  if (!patron) return false;
  try {
    return new RegExp(patron, 'i').test(norm(`${n.titulo} ${n.resumen}`));
  } catch {
    // Un regex mal escrito no debe abrir la puerta: se trata como exclusión.
    return true;
  }
}

const RE_NORMATIVO =
  /(providencia|resoluci[oó]n|decreto|reforma|nuev[oa]s? (normas?|reglas?|requisitos|plazos?|tasas?)|deroga|obligatori|entra en vigencia|gaceta|\bdof\b|\bley\b|reglamento|c[oó]digo fiscal|tasa de|porcentaje|plazo de|a partir del)/i;
const RE_SERVICIO =
  /(oficina m[oó]vil|sorteo|invita a|recorridos?|conferencia|entrevista|discurso|convenio|feria|jornada|webinar|capacitaci[oó]n|premio|reconocimiento|felicita|celebra)/i;
// Publicaciones periódicas (tipo de cambio, TIIE, UDIS, recaudación): son datos
// del día, no una norma. Con «tasa de» en la lista de señales, la nota diaria del
// Banxico se colaba como cambio normativo y proponía un artículo.
const RE_RUTINA =
  /(tipo de cambio|tiie|tasa de inter[eé]s interbancaria|valor de las udis|\budis\b|inflaci[oó]n|recaudaci[oó]n|indicadores?|estad[ií]sticas?|precio del d[oó]lar|salario m[ií]nimo vigente|d[ií]as inh[aá]biles|presupuesto general)/i;

/**
 * ¿Es un cambio de fondo y no una nota de servicios? Solo un cambio normativo
 * justifica abrir un artículo nuevo sin demanda medida; «el SAT llevará servicios
 * a 24 estados» no.
 */
export function esCambioNormativo(n: Novedad): boolean {
  const t = norm(`${n.titulo} ${n.resumen}`);
  if (RE_SERVICIO.test(t) || RE_RUTINA.test(t)) return false;
  return RE_NORMATIVO.test(t);
}

/** Marca una propuesta de artículo como ya usada, para no repetirla cada día. */
export function consumirCreacion(ruta: string, consulta: string): void {
  const cache = leerCache(ruta);
  const clave = Object.keys(cache.creaciones).find(
    (k) => norm(cache.creaciones[k]!.consulta) === norm(consulta),
  );
  if (!clave) return;
  cache.creaciones[clave] = { ...cache.creaciones[clave]!, usado: true };
  guardarCache(ruta, cache);
}

export function dominioPermitido(url: string, dominios: string[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return dominios.some((d) => host === d.toLowerCase() || host.endsWith(`.${d.toLowerCase()}`));
  } catch {
    return false;
  }
}

/**
 * El dato que propone el modelo tiene que estar en la novedad: o una cifra, o
 * dos palabras significativas seguidas. Sin esto, un «plazo de 30 días» inventado
 * pasaría como verdad.
 */
export function datoVieneDeLaNovedad(dato: string, novedad: Novedad): boolean {
  const texto = norm(`${novedad.titulo} ${novedad.resumen}`);
  const d = norm(dato);
  if (d.length < 6) return false;
  const cifras = d.match(/\d+([.,]\d+)?/g) ?? [];
  if (cifras.some((c) => texto.includes(c))) return true;
  const palabras = d.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
  if (palabras.length < 2) return false;
  const presentes = palabras.filter((w) => texto.includes(w)).length;
  return presentes / palabras.length >= 0.6;
}

/**
 * Páginas que podrían verse afectadas por la novedad.
 *
 * Se compara la CONSULTA PRINCIPAL de cada página con el texto de la novedad:
 * la proporción de palabras de la consulta que aparecen en la noticia, con al
 * menos dos coincidencias y consultas de dos o más palabras. Una consulta de una
 * sola palabra («sat») coincide con todo y no identifica ningún artículo.
 */
export function paginasCandidatas(
  novedad: Novedad,
  perfiles: PerfilUrl[],
  max = 3,
): Array<{ perfil: PerfilUrl; ratio: number; hits: number }> {
  const noticias = new Set(tokens(`${novedad.titulo} ${novedad.resumen}`));
  return perfiles
    .filter((p) => p.programa === 'IE')
    .filter((p) => (p.tipo ?? 'ARTICLE') === 'ARTICLE' || p.tipo === 'TOOL')
    .map((perfil) => {
      const ordenadas = [...perfil.consultas].sort((a, b) => b.impressions - a.impressions);
      let mejor = { ratio: 0, hits: 0 };
      for (const c of ordenadas.slice(0, 6)) {
        const qt = [...new Set(tokens(c.query))];
        if (qt.length < 2) continue;
        const hits = qt.filter((w) => noticias.has(w)).length;
        const ratio = hits / qt.length;
        if (ratio > mejor.ratio || (ratio === mejor.ratio && hits > mejor.hits)) mejor = { ratio, hits };
      }
      // El slug es la otra pista: una noticia sobre «constancia de situación
      // fiscal» debe alcanzar a la página aunque sus consultas se llamen distinto.
      const slugTokens = [...new Set(tokens(normalizarUrl(perfil.url).replace(/^https?:\/\/[^/]+/, '').replace(/-/g, ' ')))];
      const hitsSlug = slugTokens.filter((w) => noticias.has(w)).length;
      const ratioSlug = slugTokens.length > 0 ? hitsSlug / slugTokens.length : 0;
      if (hitsSlug >= 2 && ratioSlug >= 0.5 && ratioSlug > mejor.ratio) mejor = { ratio: ratioSlug, hits: hitsSlug };
      return { perfil, ...mejor };
    })
    .filter((x) => x.ratio >= 0.6 && x.hits >= 2)
    .sort((a, b) => b.ratio - a.ratio || b.hits - a.hits)
    .slice(0, max);
}

/**
 * La frase que el modelo señala como incorrecta tiene que existir en el artículo.
 * Sin esto, una «reforma» genérica que el artículo no menciona se colaba como
 * contradicción: el modelo devolvía el texto de la novedad como «dato» y una
 * paráfrasis como «cambio», y el agente reescribía una página sin motivo.
 */
export function fraseEstaEnElArticulo(frase: string, extracto: string): boolean {
  const f = norm(frase).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const e = norm(extracto).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (f.length < 12) return false;
  return e.includes(f);
}

export function leerCache(ruta: string): CacheNovedades {
  try {
    const j = JSON.parse(readFileSync(ruta, 'utf8')) as Partial<CacheNovedades>;
    return { vistos: j.vistos ?? {}, overrides: j.overrides ?? {}, creaciones: j.creaciones ?? {} };
  } catch {
    return { vistos: {}, overrides: {}, creaciones: {} };
  }
}

export function guardarCache(ruta: string, cache: CacheNovedades): void {
  mkdirSync(dirname(ruta), { recursive: true });
  const tmp = `${ruta}.tmp`;
  writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
  renameSync(tmp, ruta);
}

const hash = (s: string): string => createHash('sha1').update(s).digest('hex').slice(0, 16);

const diasDesde = (iso: string, hoy: Date): number =>
  Math.floor((hoy.getTime() - new Date(iso).getTime()) / 86_400_000);

const textoDelArticulo = (html: string): string => {
  const sinScripts = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const bloques = [...sinScripts.matchAll(/<h[123][^>]*>([\s\S]*?)<\/h[123]>|<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => limpiarHtml(m[1] ?? m[2] ?? ''))
    .filter((t) => t.length > 20);
  return bloques.slice(0, 14).join('\n').slice(0, 2400);
};

export type OpcionesRadar = {
  market: string;
  perfiles: PerfilUrl[];
  config: ConfigNovedades;
  cachePath: string;
  hoy: Date;
  offline: boolean;
  leerArticulo: (url: string) => Promise<string | null>;
  evaluar: (o: { novedad: Novedad; paginas: PaginaCandidata[] }) => Promise<RespuestaNovedad>;
  /** Propone el artículo nuevo cuando no hay página que cubra el cambio. */
  proponer?: (novedad: Novedad) => Promise<{
    ok: boolean;
    consulta: string;
    titulo: string;
    motivo: string;
    confianza: 'alta' | 'media' | 'baja';
    usage?: { promptTokens?: number; completionTokens?: number; reasoningTokens?: number };
    error?: string;
  }>;
  /** Archivo JSONL con novedades puestas a mano (canal de Venezuela). */
  manualPath?: string;
  fetchImpl?: typeof fetch;
  /** false = no escribir la caché (dry-run). */
  guardar?: boolean;
  log?: (m: string) => void;
};

/**
 * Aplica al mercado lo que ya está confirmado y busca novedades nuevas.
 * Devuelve las que quedaron como override; el ciclo las usa para decidir.
 */
export async function aplicarNovedades(o: OpcionesRadar): Promise<ResultadoRadar> {
  const log = o.log ?? (() => {});
  const uso = { entrada: 0, salida: 0, llamadas: 0 };
  const vacio: ResultadoRadar = {
    activo: o.config.activo,
    motivo: o.config.motivo ?? '',
    revisadas: 0,
    candidatas: 0,
    aplicadas: [],
    creaciones: [],
    revisiones: [],
    descartadas: [],
    uso,
  };
  if (!o.config.activo) return vacio;

  const cache = leerCache(o.cachePath);
  const ahoraIso = o.hoy.toISOString();
  const aplicadas: Aplicada[] = [];
  const creaciones: CreacionNovedad[] = [];
  const revisiones: Array<{
    url: string;
    titulo: string;
    fuente: string;
    fecha?: string;
    /** Consulta principal de la página: es con lo que el orquestador la trabaja. */
    consulta?: string;
  }> = [];
  const descartadas: string[] = [];

  const ponerOverride = (url: string, ov: OverrideExactitud): void => {
    const perfil = o.perfiles.find((p) => normalizarUrl(p.url) === normalizarUrl(url));
    if (!perfil) return;
    perfil.override = ov;
  };

  // 1. Lo confirmado en días anteriores sigue vigente hasta que se intervenga.
  for (const [url, ov] of Object.entries(cache.overrides)) {
    const edad = diasDesde(ov.confirmadoEn, o.hoy);
    if (!Number.isFinite(edad) || edad > DIAS_VIGENCIA_OVERRIDE) {
      delete cache.overrides[url];
      continue;
    }
    ponerOverride(ov.url, {
      tipo: 'VERIFIED_ACCURACY_RISK',
      fuenteOficial: ov.fuente,
      datoIncorrecto: ov.dato,
      cambioRequerido: ov.cambio,
      confianza: 'alta',
      aprobacionNecesaria: false,
    });
    aplicadas.push(ov);
  }

  // 1.b Propuestas de artículo confirmadas que aún no se han usado.
  for (const [clave, c] of Object.entries(cache.creaciones)) {
    const edad = diasDesde(c.confirmadoEn, o.hoy);
    if (!Number.isFinite(edad) || edad > DIAS_VIGENCIA_OVERRIDE) {
      delete cache.creaciones[clave];
      continue;
    }
    if (!c.usado) creaciones.push(c);
  }

  if (o.offline) return { ...vacio, aplicadas, creaciones, motivo: 'modo offline: no se consultan fuentes' };

  // 2. Leer las fuentes del día (una petición por fuente). Pasa por el guard:
  // con `fetch` crudo, el radar era la única puerta que no respetaba la
  // allowlist (y por eso el DOF «funcionaba» aquí y se bloqueaba en la
  // verificación de fuentes).
  const buscar: typeof fetch =
    o.fetchImpl ??
    (((entrada: string, init?: RequestInit) => guardedFetch(String(entrada), init ?? {})) as unknown as typeof fetch);
  const leidas: Novedad[] = [];
  let revisadas = 0;

  // 2.a Entradas puestas a mano: van primero para que, si hay tope diario, no
  // las desplace una nota automática de menor valor.
  const manuales = o.manualPath ? leerManual(o.manualPath) : [];
  if (manuales.length > 0) {
    log(`  novedades manuales: ${manuales.length}`);
    leidas.push(...manuales);
    revisadas += manuales.length;
  }
  for (const fuente of o.config.fuentes) {
    try {
      // El sumario del DOF solo trae el día en curso; esta fuente recorre los
      // últimos días para no perder una publicación si el ciclo no corrió ese día.
      if (fuente.tipo === 'dof-dias') {
        const dias = Math.min(7, Math.max(1, fuente.dias ?? 4));
        let total = 0;
        // La fecha se calcula en hora de Ciudad de México (UTC-6): a las 00:30 UTC
        // el «hoy» de UTC ya es mañana y el sumario de ese día todavía no existe.
        for (let i = 0; i < dias; i += 1) {
          const d = new Date(o.hoy.getTime() - 6 * 3_600_000 - i * 86_400_000);
          const url = `https://dof.gob.mx/index.php?year=${d.getUTCFullYear()}&month=${d.getUTCMonth() + 1}&day=${d.getUTCDate()}`;
          const res = await buscar(url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
              Accept: 'text/html;q=0.9',
            },
            signal: AbortSignal.timeout(25_000),
          });
          if (!res.ok) {
            descartadas.push(`${fuente.nombre} ${d.toISOString().slice(0, 10)}: HTTP ${res.status}`);
            continue;
          }
          // El DOF es ISO-8859-1 aunque no siempre lo declare.
          const cuerpo = decodificar(await res.arrayBuffer(), 'text/html; charset=ISO-8859-1');
          const items = parsearDofDia(cuerpo, `${fuente.nombre} ${d.toISOString().slice(0, 10)}`);
          total += items.length;
          leidas.push(...items);
        }
        revisadas += total;
        log(`  novedades ${fuente.nombre}: ${total} titular(es) en ${dias} día(s)`);
        continue;
      }
      if (fuente.tipo === 'gaceta-dias') {
        const dias = Math.min(7, Math.max(1, fuente.dias ?? 3));
        const legislatura = fuente.legislatura ?? 66;
        const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
        let total = 0;
        for (let i = 0; i < dias; i += 1) {
          const d = new Date(o.hoy.getTime() - 6 * 3_600_000 - i * 86_400_000);
          const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
          const url = `https://gaceta.diputados.gob.mx/Gaceta/${legislatura}/${d.getUTCFullYear()}/${meses[d.getUTCMonth()]}/${ymd}.html`;
          const res = await buscar(url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
              Accept: 'text/html;q=0.9',
            },
            signal: AbortSignal.timeout(25_000),
          });
          if (!res.ok) {
            descartadas.push(`${fuente.nombre} ${d.toISOString().slice(0, 10)}: HTTP ${res.status}`);
            continue;
          }
          const cuerpo = decodificar(await res.arrayBuffer(), 'text/html; charset=ISO-8859-1');
          const items = parsearGacetaParlamentaria(cuerpo, `${fuente.nombre} ${d.toISOString().slice(0, 10)}`, d.toISOString().slice(0, 10), url);
          total += items.length;
          leidas.push(...items);
        }
        revisadas += total;
        log(`  novedades ${fuente.nombre}: ${total} documento(s) en ${dias} día(s)`);
        continue;
      }
      const res = await buscar(fuente.url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
          Accept: 'application/rss+xml, application/json, text/html;q=0.9',
        },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        descartadas.push(`${fuente.nombre}: HTTP ${res.status}`);
        continue;
      }
      const cuerpo = decodificar(await res.arrayBuffer(), res.headers.get('content-type'));
      const items =
        fuente.tipo === 'listado' ? parsearListado(cuerpo, fuente.nombre, fuente.url) : parsearFuente(fuente.tipo, cuerpo, fuente.nombre);
      revisadas += items.length;
      log(`  novedades ${fuente.nombre}: ${items.length} titular(es)`);
      leidas.push(...items);
    } catch (e) {
      descartadas.push(`${fuente.nombre}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const maxDias = o.config.maxDias ?? 21;
  // Tolerancia de 2 días hacia el futuro: el reloj del servidor y el del portal no
  // siempre coinciden y una nota «del futuro» se descartaba sin decir nada.
  const enVentana = (n: Novedad): boolean => {
    if (!n.fecha) return true;
    const d = diasDesde(n.fecha, o.hoy);
    return Number.isFinite(d) && d >= -2 && d <= maxDias;
  };
  for (const n of leidas) {
    if (!enVentana(n)) descartadas.push(`«${n.titulo.slice(0, 80)}»: fuera de la ventana de ${maxDias} días (${n.fecha})`);
  }
  const nuevas = leidas
    .filter((n) => !esTemaExcluido(n, o.config.excluir))
    .filter((n) => esRelevante(n))
    .filter(enVentana)
    .filter((n) => n.url !== '' && dominioPermitido(n.url, o.config.dominios))
    .filter((n) => !cache.vistos[hash(n.url)])
    .sort((a, b) => (b.fecha ?? '').localeCompare(a.fecha ?? ''))
    .slice(0, o.config.maxPorDia ?? 5);

  const maxLlamadas = o.config.maxLlamadas ?? 3;
  let llamadas = 0;

  for (const novedad of nuevas) {
    const clave = hash(novedad.url);
    const cercanas = paginasCandidatas(novedad, o.perfiles);
    if (cercanas.length > 0) {
      // Hay pieza del tema: la ley cambió y hay que mirarla. No se escribe nada
      // aquí; se deja a la vista para que el ciclo lo revise o lo avise.
      if (esCambioNormativo(novedad) && revisiones.length < 5) {
        const perfilTocado = cercanas[0]!.perfil;
        const consultaPagina = [...perfilTocado.consultas].sort((a, b) => b.impressions - a.impressions)[0]?.query;
        revisiones.push({
          url: perfilTocado.url,
          titulo: novedad.titulo,
          fuente: novedad.fuente,
          ...(novedad.fecha ? { fecha: novedad.fecha } : {}),
          ...(consultaPagina ? { consulta: consultaPagina } : {}),
        });
      }
    }
    if (cercanas.length === 0) {
      // Sin página que la cubra: si es un cambio normativo de fondo, es un
      // hueco editorial con fuente y se propone artículo nuevo. Una nota de
      // servicios se descarta sin gastar modelo.
      if (o.proponer && llamadas < maxLlamadas && esCambioNormativo(novedad)) {
        llamadas += 1;
        try {
          const p = await o.proponer(novedad);
          if (p.usage) {
            uso.entrada += p.usage.promptTokens ?? 0;
            uso.salida += p.usage.completionTokens ?? 0;
            uso.llamadas += 1;
          }
          if (p.ok && p.confianza === 'alta' && p.consulta.trim().length >= 8) {
            const c: CreacionNovedad = {
              consulta: p.consulta.trim(),
              titulo: p.titulo.trim() || p.consulta.trim(),
              motivo: p.motivo.trim() || novedad.titulo,
              fuente: novedad.url,
              fuenteNombre: novedad.fuente,
              fechaNovedad: novedad.fecha,
              confirmadoEn: ahoraIso,
            };
            cache.creaciones[clave] = c;
            cache.vistos[clave] = { fecha: ahoraIso, resultado: 'creacion' };
            creaciones.push(c);
            log(`  ✎ artículo nuevo propuesto: «${c.consulta}»`);
            continue;
          }
          descartadas.push(
            `«${novedad.titulo}»: no justifica artículo nuevo (${p.ok ? p.confianza : (p.error ?? 'sin respuesta')})`,
          );
        } catch (e) {
          descartadas.push(`«${novedad.titulo}»: el modelo falló (${e instanceof Error ? e.message : String(e)})`);
        }
      } else {
        descartadas.push(
          `«${novedad.titulo}»: sin página que la cubra${esCambioNormativo(novedad) ? ' (sin cupo para proponer hoy)' : ' y no es un cambio normativo'}`,
        );
      }
      cache.vistos[clave] = cache.vistos[clave] ?? { fecha: ahoraIso, resultado: 'sin-pagina' };
      continue;
    }
    if (llamadas >= maxLlamadas) break;

    const paginas: PaginaCandidata[] = [];
    for (const { perfil } of cercanas) {
      const html = await o.leerArticulo(perfil.url);
      paginas.push({
        url: perfil.url,
        titulo: perfil.consultas[0]?.query ?? perfil.url,
        extracto: html ? textoDelArticulo(html) : '(no se pudo leer el artículo)',
      });
    }

    llamadas += 1;
    let r: RespuestaNovedad;
    try {
      r = await o.evaluar({ novedad, paginas });
    } catch (e) {
      descartadas.push(`«${novedad.titulo}»: el modelo falló (${e instanceof Error ? e.message : String(e)})`);
      continue;
    }
    if (r.usage) {
      uso.entrada += r.usage.promptTokens ?? 0;
      uso.salida += r.usage.completionTokens ?? 0;
      uso.llamadas += 1;
    }
    if (!r.ok) {
      descartadas.push(`«${novedad.titulo}»: ${r.error ?? 'sin respuesta'}`);
      continue;
    }

    const pagina = r.pagina ? paginas.find((p) => normalizarUrl(p.url) === normalizarUrl(r.pagina!)) : undefined;
    const datoConcreto = r.dato.length > 0 && r.dato.length <= 300 && datoVieneDeLaNovedad(r.dato, novedad);
    const fraseReal = pagina ? fraseEstaEnElArticulo(r.frase, pagina.extracto) : false;
    if (!pagina || r.confianza !== 'alta' || !datoConcreto || !fraseReal) {
      cache.vistos[clave] = { fecha: ahoraIso, resultado: 'sin-efecto' };
      descartadas.push(
        `«${novedad.titulo}»: ${
          !pagina
            ? 'el modelo no señala una página'
            : r.confianza !== 'alta'
              ? `confianza ${r.confianza}`
              : !datoConcreto
                ? 'el dato no es concreto o no aparece en la novedad'
                : 'la frase señalada no está en el artículo (no hay contradicción demostrable)'
        }`,
      );
      continue;
    }

    const ov: OverrideGuardado = {
      url: normalizarUrl(pagina.url),
      dato: r.dato,
      cambio: r.cambio,
      fuente: novedad.url,
      fuenteNombre: novedad.fuente,
      fechaNovedad: novedad.fecha,
      confirmadoEn: ahoraIso,
    };
    cache.overrides[ov.url] = ov;
    cache.vistos[clave] = { fecha: ahoraIso, resultado: 'override' };
    ponerOverride(ov.url, {
      tipo: 'VERIFIED_ACCURACY_RISK',
      fuenteOficial: novedad.url,
      datoIncorrecto: ov.dato,
      cambioRequerido: ov.cambio,
      confianza: 'alta',
      aprobacionNecesaria: false,
    });
    aplicadas.push(ov);
  }

  if (o.guardar !== false) guardarCache(o.cachePath, cache);
  return {
    activo: true,
    motivo: '',
    revisadas,
    candidatas: nuevas.length,
    aplicadas,
    creaciones,
    revisiones,
    descartadas,
    uso,
  };
}
