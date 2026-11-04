/**
 * Tipo de contenido, clasificado sin modelo.
 *
 * Una herramienta o una calculadora nunca deben entrar al generador de
 * artículos: no son texto editorial y reescribirlas rompe producto.
 */

export type TipoContenido =
  | 'ARTICLE'
  | 'TOOL'
  | 'CALCULATOR'
  | 'LANDING_PAGE'
  | 'CATEGORY_ARCHIVE'
  | 'HOME'
  | 'MEDIA'
  | 'UNKNOWN';

const TIPOS_WP: Record<string, TipoContenido> = {
  post: 'ARTICLE',
  posts: 'ARTICLE',
  entry: 'ARTICLE',
  glosario: 'ARTICLE',
  page: 'LANDING_PAGE',
  descargables: 'TOOL',
  herramienta: 'TOOL',
  herramientas: 'TOOL',
  calculadora: 'CALCULATOR',
  calculadoras: 'CALCULATOR',
};

const PATRONES: Array<{ re: RegExp; tipo: TipoContenido }> = [
  { re: /\.(jpe?g|png|gif|webp|svg|pdf|mp4|zip)$/i, tipo: 'MEDIA' },
  { re: /\/wp-content\/uploads\//i, tipo: 'MEDIA' },
  { re: /\/(calculadora|calculadoras|simulador)[-/]/i, tipo: 'CALCULATOR' },
  { re: /\/(herramienta|herramientas|descargables?|tool)[-/]/i, tipo: 'TOOL' },
  { re: /\/(categoria|category|tag|etiqueta|autor|author)(\/|$)/i, tipo: 'CATEGORY_ARCHIVE' },
];

export type EntradaTipo = {
  url: string;
  /** Tipo de contenido que declara WordPress. */
  wpType?: string;
  /** Categorías o taxonomías, si se conocen. */
  categorias?: string[];
  /** Plantilla del tema, si se conoce. */
  template?: string;
  /** Ruta raíz del mercado, p. ej. /mexico/. */
  basePath?: string;
};

export function clasificarTipoContenido(e: EntradaTipo): TipoContenido {
  // Herramienta por nombre: manda sobre el tipo de WordPress, porque estas
  // páginas se guardan como entradas aunque no sean artículos.
  let rutaTemprana = '';
  try {
    rutaTemprana = new URL(e.url).pathname;
  } catch {
    rutaTemprana = e.url;
  }
  if (/(calculadora|simulador)/i.test(rutaTemprana)) return 'CALCULATOR';
  if (/(plantilla|facturador-gratuito)/i.test(rutaTemprana)) return 'TOOL';

  const declarado = (e.wpType ?? '').toLowerCase().trim();
  if (declarado && TIPOS_WP[declarado]) return TIPOS_WP[declarado];
  // WordPress devuelve el nombre del tipo en plural en algunos sitios.
  if (declarado.endsWith('s') && TIPOS_WP[declarado.slice(0, -1)]) return TIPOS_WP[declarado.slice(0, -1)] as TipoContenido;

  const plantilla = (e.template ?? '').toLowerCase();
  if (plantilla.includes('tool') || plantilla.includes('calculadora')) return 'TOOL';
  if (plantilla.includes('page')) return 'LANDING_PAGE';

  let ruta = '';
  try {
    ruta = new URL(e.url).pathname;
  } catch {
    ruta = e.url;
  }
  const base = e.basePath && e.basePath !== '/' ? e.basePath.replace(/\/+$/, '') : '';
  if (base && (ruta === base || `${ruta}/` === `${base}/`)) return 'HOME';

  for (const p of PATRONES) {
    if (p.re.test(ruta)) return p.tipo;
  }

  const categorias = (e.categorias ?? []).join(' ').toLowerCase();
  if (/(herramienta|calculadora)/.test(categorias)) return 'TOOL';

  // Nombres que en este blog siempre son herramienta, aunque WordPress los
  // guarde como entrada: calculadoras, simuladores y plantillas descargables.
  if (/(calculadora|simulador|plantilla|facturador-gratuito)/i.test(ruta)) return 'TOOL';

  if (ruta.split('/').filter(Boolean).length === 0) return 'HOME';
  if (declarado === '') return 'UNKNOWN';
  return 'UNKNOWN';
}

/** Solo los artículos entran al ciclo editorial. */
export function esElegibleEditorial(tipo: TipoContenido): boolean {
  return tipo === 'ARTICLE';
}
