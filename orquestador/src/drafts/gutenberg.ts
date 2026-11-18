/**
 * Convierte el HTML plano que produce el pipeline en bloques de Gutenberg.
 *
 * Por qué: WordPress guarda el HTML sin marcadores de bloque como un único
 * bloque clásico. En el editor eso se ve como un bloque gigante donde no se
 * puede hacer clic en un párrafo, un H2 o una tabla para corregirlos: hay que
 * editar el HTML a mano. Los artículos escritos en el editor tienen 60-90
 * bloques y este HTML tenía 0 (medido el 17-nov-2026 en /venezuela/que-es-libro-mayor/).
 *
 * Regla de seguridad: solo se convierten en bloques nativos los elementos que
 * WordPress vuelve a serializar EXACTAMENTE igual —`<p>` y `<hN>` sin atributos—.
 * Todo lo demás (componentes con estilo en línea, tablas maquetadas, listas con
 * atributos, figuras) va dentro de un bloque `wp:html`, que acepta cualquier
 * marcado y por definición no se marca como inválido. Nunca se inventa un bloque
 * nativo que WordPress pueda rechazar con «contenido inesperado».
 *
 * El texto no se toca: el contenido interno de cada elemento se copia tal cual.
 */

const NATIVOS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/** Clases con las que WordPress mismo serializa un párrafo o un encabezado. */
const CLASES_NATIVAS = new Set(['wp-block-paragraph', 'wp-block-heading']);

/** Elementos sin cierre. */
const VACIOS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'col']);

/** Elementos que se consideran de nivel de bloque: si aparecen, cortan un texto. */
const BLOQUE = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot',
  'tr', 'td', 'th', 'figure', 'figcaption', 'div', 'section', 'header', 'footer', 'blockquote',
  'pre', 'hr', 'iframe', 'form', 'nav', 'aside', 'article', 'dl', 'dt', 'dd',
]);

type Trozo =
  | { clase: 'elemento'; tag: string; atributos: string; interior: string; crudo: string }
  | { clase: 'texto'; crudo: string };

/** Devuelve el índice justo después del cierre del elemento que empieza en `inicio`. */
function finDelElemento(html: string, inicio: number, tag: string): number {
  const abre = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const cierra = new RegExp(`</${tag}\\s*>`, 'gi');
  abre.lastIndex = inicio;
  const primera = abre.exec(html);
  if (!primera) return -1;
  let profundidad = 1;
  let cursor = primera.index + primera[0].length;
  while (cursor < html.length) {
    abre.lastIndex = cursor;
    cierra.lastIndex = cursor;
    const a = abre.exec(html);
    const c = cierra.exec(html);
    if (!c) return -1;
    if (a && a.index < c.index) {
      profundidad += 1;
      cursor = a.index + a[0].length;
      continue;
    }
    profundidad -= 1;
    cursor = c.index + c[0].length;
    if (profundidad === 0) return cursor;
  }
  return -1;
}

/** Trocea el HTML en elementos de nivel de bloque y texto suelto. */
export function trocear(html: string): Trozo[] {
  const trozos: Trozo[] = [];
  let i = 0;
  let texto = '';
  const volcarTexto = () => {
    if (texto.trim()) trozos.push({ clase: 'texto', crudo: texto });
    texto = '';
  };

  while (i < html.length) {
    const m = /^<([a-zA-Z][\w-]*)([^>]*)>/.exec(html.slice(i));
    if (!m) {
      texto += html[i];
      i += 1;
      continue;
    }
    const tag = (m[1] ?? '').toLowerCase();
    const atributos = (m[2] ?? '').trim();

    if (!BLOQUE.has(tag) && !VACIOS.has(tag)) {
      // Etiqueta en línea (strong, a, span…): forma parte del texto.
      texto += m[0];
      i += m[0].length;
      continue;
    }

    if (VACIOS.has(tag)) {
      volcarTexto();
      trozos.push({ clase: 'elemento', tag, atributos, interior: '', crudo: m[0] });
      i += m[0].length;
      continue;
    }

    const fin = finDelElemento(html, i, tag);
    if (fin < 0) {
      // Sin cierre: se deja como texto para no inventar estructura.
      texto += m[0];
      i += m[0].length;
      continue;
    }
    volcarTexto();
    const crudo = html.slice(i, fin);
    const cierre = `</${tag}>`.length;
    trozos.push({ clase: 'elemento', tag, atributos, interior: crudo.slice(m[0].length, crudo.length - cierre), crudo });
    i = fin;
  }
  volcarTexto();
  return trozos;
}

const bloqueHtml = (crudo: string): string => `<!-- wp:html -->\n${crudo}\n<!-- /wp:html -->`;

/**
 * HTML plano → contenido con bloques de Gutenberg.
 *
 * - Idempotente: si el contenido ya trae bloques, se devuelve igual.
 * - Apagable: `EDITORIAL_BLOQUES=0` devuelve el HTML sin tocar (rollback sin
 *   desplegar, por si el editor se queja en algún sitio).
 */
export function htmlABloques(html: string): string {
  if (!html || !html.trim()) return html;
  if (process.env.EDITORIAL_BLOQUES === '0') return html;
  if (/<!--\s+wp:/.test(html)) return html;

  const bloques: string[] = [];
  for (const t of trocear(html)) {
    if (t.clase === 'texto') {
      bloques.push(bloqueHtml(t.crudo.trim()));
      continue;
    }
    const nivel = /^h([1-6])$/.exec(t.tag);
    // Además de los elementos sin atributos se aceptan los que llevan solo la
    // clase que WordPress escribe en su propio guardado (`wp-block-paragraph`,
    // `wp-block-heading`). Sin esto, el cuerpo de una entrada que pasó por el
    // editor o por un guardado filtrado se convierte en decenas de bloques HTML
    // y el texto sigue sin poder clicarse.
    const soloClase = /^\s*class="([a-z0-9-]+)"\s*$/i.exec(t.atributos);
    const clase = soloClase?.[1] ?? '';
    const nativo = NATIVOS.has(t.tag) && (t.atributos === '' || CLASES_NATIVAS.has(clase));
    if (!nativo) {
      bloques.push(bloqueHtml(t.crudo));
      continue;
    }
    const attrs = clase ? ` {"className":"${clase}"}` : '';
    if (nivel) {
      // El encabezado nativo lleva siempre la clase que WordPress espera.
      const claseH = ` class="${clase || 'wp-block-heading'}"`;
      bloques.push(`<!-- wp:heading${attrs} -->\n<h${nivel[1]}${claseH}>${t.interior}</h${nivel[1]}>\n<!-- /wp:heading -->`);
    } else {
      const claseP = clase ? ` class="${clase}"` : '';
      bloques.push(`<!-- wp:paragraph${attrs} -->\n<p${claseP}>${t.interior}</p>\n<!-- /wp:paragraph -->`);
    }
  }
  return bloques.join('\n\n');
}

/** Solo para diagnóstico: cuántos bloques de cada tipo saldrían. */
export function contarBloques(html: string): { nativos: number; html: number } {
  const salida = htmlABloques(html);
  return {
    nativos: (salida.match(/<!-- wp:(paragraph|heading) -->/g) ?? []).length,
    html: (salida.match(/<!-- wp:html -->/g) ?? []).length,
  };
}
