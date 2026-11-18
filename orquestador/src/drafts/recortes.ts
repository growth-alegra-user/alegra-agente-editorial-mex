/**
 * Recortes deterministas de las medidas de texto.
 *
 * El validador exige `title` entre 45 y 65 caracteres y `metaDescription` entre
 * 130 y 165. Cuando el modelo se pasa por dos o tres caracteres, el pipeline
 * pide una regeneración completa —miles de tokens— para resolver un problema de
 * conteo. Estas funciones cierran el caso sin modelo: cortan por palabra y sin
 * tocar la keyword.
 *
 * Solo recortan. Si el texto se queda corto NO se rellena aquí: alargar exige
 * criterio y eso sí es trabajo del modelo.
 */

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Corta por límite de palabra sin dejar signos sueltos al final. */
function cortarPorPalabra(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  const corte = texto.slice(0, max + 1);
  const ultimoEspacio = corte.lastIndexOf(' ');
  let base = ultimoEspacio > 0 ? corte.slice(0, ultimoEspacio) : texto.slice(0, max);
  base = base.replace(/[\s,;:.\-–—|/]+$/u, '').trim();
  return base;
}

/**
 * Deja el título dentro de [min, max].
 * - Si se pasa de `max`, corta por palabra.
 * - Si el corte se llevaría la keyword, se prueba a cortar antes de ella…
 *   y si no hay forma, devuelve el original para que el validador decida.
 */
export function ajustarTitulo(titulo: string, keyword = '', min = 45, max = 65): string {
  const t = norm(titulo);
  if (t.length <= max) return t;
  const recortado = cortarPorPalabra(t, max);
  const kw = keyword.trim().toLowerCase();
  if (kw && !recortado.toLowerCase().includes(kw) && t.toLowerCase().includes(kw)) {
    // La keyword quedó fuera: no se fuerza aquí, lo resuelve el modelo.
    return t;
  }
  return recortado.length >= min ? recortado : t;
}

/**
 * Deja la meta descripción dentro de [min, max].
 * Regla dura: la keyword debe seguir presente. Si cortar la elimina, se devuelve
 * el original — mejor un reintento que una meta sin la keyword.
 */
export function ajustarMeta(descripcion: string, keyword = '', min = 130, max = 165): string {
  const d = norm(descripcion);
  if (d.length <= max) return d;
  const recortado = cortarPorPalabra(d, max);
  const kw = keyword.trim().toLowerCase();
  if (kw && !recortado.toLowerCase().includes(kw) && d.toLowerCase().includes(kw)) {
    return d;
  }
  return recortado.length >= min ? recortado : d;
}

/** Extracto del post: 138-160 caracteres, mismas reglas. */
export function ajustarExtracto(extracto: string, keyword = '', min = 138, max = 160): string {
  return ajustarMeta(extracto, keyword, min, max);
}

export type AjusteMedidas = {
  title: string;
  metaDescription: string;
  excerpt: string;
  cambiados: string[];
};

/**
 * Aplica los tres recortes de golpe y dice cuáles cambiaron, para que el
 * postflight pueda informar «se recortó el título (72 → 63)» en vez de pedir
 * otra generación.
 */
export function ajustarMedidas(e: {
  title: string;
  metaDescription: string;
  excerpt: string;
  keyword?: string;
}): AjusteMedidas {
  const cambiados: string[] = [];
  const title = ajustarTitulo(e.title, e.keyword);
  if (title !== norm(e.title)) cambiados.push(`título ${norm(e.title).length} → ${title.length}`);
  const metaDescription = ajustarMeta(e.metaDescription, e.keyword);
  if (metaDescription !== norm(e.metaDescription)) {
    cambiados.push(`meta ${norm(e.metaDescription).length} → ${metaDescription.length}`);
  }
  const excerpt = ajustarExtracto(e.excerpt, e.keyword);
  if (excerpt !== norm(e.excerpt)) cambiados.push(`extracto ${norm(e.excerpt).length} → ${excerpt.length}`);
  return { title, metaDescription, excerpt, cambiados };
}
