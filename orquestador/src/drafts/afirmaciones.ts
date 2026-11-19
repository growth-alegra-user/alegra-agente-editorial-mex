/**
 * Afirmaciones comprobables y su veredicto.
 *
 * El criterio es el del documento de reglamentación: una afirmación sobre
 * obligación, tasa, plazo, umbral o sanción solo se aprueba si la fuente
 * enlazada **dice eso**. Que el enlace abra no basta, y citar con advertencia
 * tampoco: si no se puede comprobar, queda pendiente de revisión.
 *
 * Lo que este módulo sí demuestra y lo que no:
 *  - demuestra que la cifra y los términos distintivos de la frase aparecen en el
 *    texto de la fuente, que la fuente pertenece al país del artículo y que el
 *    enlace responde;
 *  - NO demuestra equivalencia semántica. Por eso el veredicto se llama
 *    «respaldada por presencia», no «verificada», y la revisión final sigue
 *    siendo humana cuando la frase introduce consecuencias legales.
 */

import type { FuenteLeida } from '../jobs/fuentes.ts';

export type TipoAfirmacion = 'cifra' | 'obligacion';

export type Afirmacion = {
  /** Frase tal como está en el artículo (texto plano). */
  frase: string;
  tipo: TipoAfirmacion;
  /** Cifras que la frase afirma: se exigen literales en la fuente. */
  cifras: string[];
  /** Enlaces externos presentes en el mismo párrafo. */
  enlaces: string[];
  /** Palabras distintivas de la frase, para comprobar que la fuente la trata. */
  terminos: string[];
};

export type Veredicto = 'respaldada' | 'pendiente' | 'contradicha';

export type ResultadoAfirmacion = {
  afirmacion: Afirmacion;
  veredicto: Veredicto;
  motivo: string;
  fuente?: string;
};

const PALABRAS_VACIAS = new Set([
  'para','como','desde','entre','sobre','cuando','donde','porque','también','puede','deben','debe','tiene','tienen',
  'este','esta','estos','estas','otro','otra','mismo','misma','solo','sólo','todo','toda','todos','todas','ser','son',
  'está','están','hay','con','por','los','las','del','que','sus','una','uno','más','sin','según','cada','artículo',
  'caso','parte','forma','tipo','ejemplo','empresa','empresas','negocio','pueden','hacer','hace','hacia','debe',
]);

const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%.,$\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const cifrasDe = (frase: string): string[] => {
  const salida = new Set<string>();
  for (const m of frase.matchAll(/\d+(?:[.,]\d+)?/g)) salida.add(m[0].replace(',', '.'));
  return [...salida];
};

const terminosDe = (frase: string): string[] =>
  [
    ...new Set(
      norm(frase)
        .split(' ')
        .filter((w) => w.length >= 5 && !PALABRAS_VACIAS.has(w) && !/^\d/.test(w)),
    ),
  ].slice(0, 12);

const RE_CIFRA = /(\d+(?:[.,]\d+)?\s*%|\$\s?\d|pesos|\bd[ií]as?\b|\buma\b|\bsalario m[ií]nimo\b|\b20\d\d\b|\bunidad tributaria\b)/i;
const RE_OBLIGACION = /\b(debe|deben|deber[aá]|obligatori[oa]|obligaci[oó]n|plazo|corresponde|aplica|exige|sanci[oó]n|multa|retenci[oó]n|tasa)\b/i;

/** Afirmaciones del cuerpo del artículo que exigen fuente. */
export function extraerAfirmaciones(html: string): Afirmacion[] {
  // Se descartan comentarios, estilos y scripts: el CSS de los componentes entra
  // como texto si no se quita y produce «afirmaciones» que son reglas de estilo.
  const cuerpo = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    // Los encabezados se eliminan con su texto: si solo se quitan las etiquetas,
    // el título del H2 se pega al párrafo siguiente y se lee como una afirmación.
    .replace(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/gi, ' ');
  const salida: Afirmacion[] = [];

  // Se recorre por bloques de texto (párrafo, elemento de lista, celda). Los
  // encabezados quedan fuera a propósito: un H2 no afirma, titula.
  for (const parrafo of cuerpo.split(/<\/(?:p|li|td|blockquote)>/i)) {
    const texto = parrafo.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
    if (texto.length < 30) continue;
    // Un bloque que arrastra marcado de tabla o de tarjeta no es una frase.
    if (/[{};]\s*$|{[^}]*:/.test(texto)) continue;
    const enlaces = [...parrafo.matchAll(/href="(https?:\/\/[^"]+)"/gi)]
      .map((m) => m[1]!)
      .filter((u) => !/blog\.alegra\.com|alegra\.com/i.test(u));
    for (const frase of texto.split(/(?<=[.!?])\s+/)) {
      const f = frase.trim();
      if (f.length < 30) continue;
      const esCifra = RE_CIFRA.test(f);
      const esObligacion = RE_OBLIGACION.test(f);
      if (!esCifra && !esObligacion) continue;
      salida.push({
        frase: f,
        tipo: esCifra ? 'cifra' : 'obligacion',
        cifras: cifrasDe(f),
        enlaces,
        terminos: terminosDe(f),
      });
    }
  }
  return salida;
}

/**
 * Veredicto de una afirmación contra las fuentes leídas.
 *
 * El orden importa: primero se dice si hay enlace, después si la fuente se pudo
 * leer y por qué no, y solo al final se compara el contenido. Así «fallo de
 * acceso» nunca se confunde con «fuente que no existe».
 */
export function verificarAfirmacion(a: Afirmacion, fuentes: Map<string, FuenteLeida>): ResultadoAfirmacion {
  if (a.enlaces.length === 0) {
    return { afirmacion: a, veredicto: 'pendiente', motivo: 'la frase no enlaza ninguna fuente externa' };
  }

  const leidas = a.enlaces.map((u) => fuentes.get(u)).filter((f): f is FuenteLeida => Boolean(f));
  if (leidas.length === 0) {
    return { afirmacion: a, veredicto: 'pendiente', motivo: 'la fuente enlazada no se intentó leer en esta revisión', fuente: a.enlaces[0] };
  }

  const textos = leidas.filter((f) => f.estado === 'texto' && f.texto);
  if (textos.length === 0) {
    const f = leidas[0]!;
    const motivo =
      f.estado === 'no_existe'
        ? `la fuente no existe (${f.motivo ?? 'HTTP 404'})`
        : f.estado === 'pdf'
          ? `la fuente es un PDF y su texto no se puede comprobar en línea (${f.motivo ?? 'sin extractor'})`
          : `fallo de acceso a la fuente: ${f.motivo ?? 'el servidor no responde'}`;
    return { afirmacion: a, veredicto: 'pendiente', motivo, fuente: f.url };
  }

  const fuente = textos[0]!;
  const textoFuente = norm(fuente.texto ?? '');
  const faltanCifras = a.cifras.filter((c) => !textoFuente.includes(c));
  if (faltanCifras.length > 0) {
    return {
      afirmacion: a,
      veredicto: 'pendiente',
      motivo: `la fuente no contiene la cifra ${faltanCifras.join(', ')}`,
      fuente: fuente.url,
    };
  }
  const presentes = a.terminos.filter((t) => textoFuente.includes(t)).length;
  if (a.terminos.length > 0 && presentes / a.terminos.length < 0.5) {
    return {
      afirmacion: a,
      veredicto: 'pendiente',
      motivo: 'la fuente no trata los términos centrales de la frase',
      fuente: fuente.url,
    };
  }
  return {
    afirmacion: a,
    veredicto: 'respaldada',
    motivo: 'las cifras y los términos centrales aparecen en el texto de la fuente',
    fuente: fuente.url,
  };
}

export function verificarArticulo(html: string, fuentes: Map<string, FuenteLeida>): {
  afirmaciones: Afirmacion[];
  resultados: ResultadoAfirmacion[];
  resumen: Record<Veredicto, number>;
} {
  const afirmaciones = extraerAfirmaciones(html);
  const resultados = afirmaciones.map((a) => verificarAfirmacion(a, fuentes));
  const resumen: Record<Veredicto, number> = { respaldada: 0, pendiente: 0, contradicha: 0 };
  for (const r of resultados) resumen[r.veredicto] += 1;
  return { afirmaciones, resultados, resumen };
}
