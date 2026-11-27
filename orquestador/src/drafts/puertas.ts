/**
 * Puertas de código del artículo (etapa 5).
 *
 * Lo que se puede medir no lo decide el modelo: si falta la respuesta directa,
 * la keyword no está en el H1, el H1 repite el meta título o no hay tabla ni
 * cálculo, el artículo no sale. Cada puerta devuelve un mensaje accionable, que
 * es lo que el reparador recibe para corregir.
 *
 * No reemplaza al validador de SEO ni a la completitud: se suma a ellos.
 */

import { describirAvisos, revisarTildes } from './ortografia.ts';

export type EntradaPuertas = {
  html: string;
  /** H1 del artículo tal como lo declara el contenido estructurado. */
  h1: string;
  /** Meta título de Rank Math. Debe ser distinto del H1. */
  metaTitulo: string;
  /** Meta descripción de Rank Math. Si viene, también se revisa la ortografía. */
  metaDescripcion?: string;
  keyword: string;
  /**
   * Consulta que justificó crear la pieza. Si viene, el H1 tiene que responder a
   * ELLA y no a otra cosa. Caso real: se creó «consultar rfc» en Panamá y salió
   * un artículo de facturación electrónica, que además competía con una URL
   * existente del mismo tema.
   */
  consultaObjetivo?: string;
  secundarias?: string[];
  /**
   * Asignación del brief: qué secundaria se resuelve en qué sección. Si viene,
   * se exige que la keyword esté DENTRO de esa sección y no suelta por el texto.
   */
  asignaciones?: Array<{ h2: string; keywords: string[] }>;
  /**
   * El tema no tiene fuente oficial en el catálogo del mercado. La referencia
   * externa pasa a recomendada: exigirla obligaba al redactor a enlazar un
   * trámite que no viene al caso, y sin esa salida el artículo no podía
   * publicarse nunca (MX, «remisiones», 19-nov).
   */
  fuenteExternaOpcional?: boolean;
};

export type SalidaPuertas = {
  /** Fallos que impiden publicar. */
  bloqueantes: string[];
  /** Señales que conviene mirar, pero no frenan la publicación. */
  avisos: string[];
};

/**
 * Texto comparable: sin etiquetas, sin acentos y sin signos.
 *
 * Los acentos se quitan con NFD: WordPress devuelve «régimen» ya compuesto (una
 * sola letra), así que quitar solo los diacríticos combinables no bastaba y la
 * keyword «regimen» no coincidía con el texto.
 */
const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'en', 'mi', 'tu', 'y', 'o', 'para', 'por', 'con', 'que', 'los', 'las', 'un', 'una', 'al', 'lo', 'se', 'su']);

/** ¿El texto cubre el concepto de la keyword? (70 % de sus palabras significativas) */
export function cubreConcepto(texto: string, keyword: string, minimo = 0.7): boolean {
  const palabras = norm(keyword)
    .split(' ')
    .filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w));
  if (palabras.length === 0) return norm(texto).includes(norm(keyword));
  const t = norm(texto);
  return palabras.filter((w) => t.includes(w)).length / palabras.length >= minimo;
}

/** Bloques de la introducción: los párrafos que van después del H1. */
export function primerParrafo(html: string): string {
  const desdeH1 = html.search(/<h1\b/i);
  const cuerpo = desdeH1 >= 0 ? html.slice(desdeH1) : html;
  for (const m of cuerpo.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = norm(m[1] ?? '');
    if (t.split(' ').length >= 25) return t;
  }
  return '';
}

/** Texto sin etiquetas pero CON signos: para detectar cálculos (%) y fórmulas. */
const textoConSignos = (t: string): string => t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Palabras significativas de un texto ya normalizado. */
const palabrasClave = (t: string): string[] => norm(t).split(' ').filter((w) => w.length > 3);

/**
 * Texto de la sección cuyo H2 corresponde al del brief: desde ese H2 hasta el
 * siguiente. Se compara por palabras y no por la frase exacta, porque el
 * redactor puede ajustar artículos o preposiciones sin salirse del contrato.
 */
export function textoDeSeccion(html: string, h2: string): string {
  const buscadas = palabrasClave(h2);
  if (buscadas.length === 0) return '';
  const marcas = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => ({
    texto: m[1] ?? '',
    desde: m.index ?? 0,
    hasta: (m.index ?? 0) + m[0].length,
  }));
  const indice = marcas.findIndex((m) => {
    const t = norm(m.texto);
    const comunes = buscadas.filter((w) => t.includes(w)).length;
    return comunes >= 2 && comunes / buscadas.length >= 0.6;
  });
  if (indice < 0) return '';
  const desde = marcas[indice]!.hasta;
  const hasta = marcas[indice + 1]?.desde ?? html.length;
  return norm(html.slice(desde, hasta));
}

const contar = (html: string, etiqueta: string): number =>
  (html.match(new RegExp(`<${etiqueta}\\b`, 'gi')) ?? []).length;

/** Dominios que no son fuente externa: el propio blog y las redes. */
const INTERNO = /(^|\.)alegra\.com$|(^|\.)alegrablog\.com$/i;

export function evaluarPuertas(o: EntradaPuertas): SalidaPuertas {
  const bloqueantes: string[] = [];
  const avisos: string[] = [];

  // 1. Un solo H1: dos encabezados de nivel 1 rompen la jerarquía y WordPress
  //    ya pone el suyo como título de la entrada.
  const h1s = contar(o.html, 'h1');
  if (h1s > 1) bloqueantes.push(`el artículo tiene ${h1s} H1: debe haber uno solo, el del artículo`);

  // 2. La keyword principal en el H1: es lo que Google lee como tema.
  if (o.keyword && !cubreConcepto(o.h1, o.keyword)) {
    bloqueantes.push(`el H1 no nombra la keyword principal «${o.keyword}»`);
  }

  // 3. H1 y meta título no pueden ser el mismo texto: se desperdicia la
  //    oportunidad de decir dos cosas útiles.
  if (o.metaTitulo && o.h1 && norm(o.metaTitulo) === norm(o.h1)) {
    bloqueantes.push('el H1 y el meta título son idénticos: el meta título debe decir algo distinto');
  }

  // 3.b Tildes y siglas en lo que Google indexa. El título SEO y el H1 son
  //     bloqueantes: un título sin tilde («catalogo») se publica y se queda.
  const enTitulos = [
    ...revisarTildes(o.metaTitulo, 'título SEO'),
    ...revisarTildes(o.h1, 'H1'),
    ...(o.metaDescripcion ? revisarTildes(o.metaDescripcion, 'meta descripción') : []),
  ];
  if (enTitulos.length > 0) {
    bloqueantes.push(`ortografía en lo indexado: ${describirAvisos(enTitulos)}`);
  }
  const enCuerpo = revisarTildes(o.html, 'cuerpo');
  if (enCuerpo.length > 0) {
    avisos.push(`${enCuerpo.length} palabra(s) del cuerpo sin tilde o con sigla en minúscula: ${describirAvisos(enCuerpo)}`);
  }

  // 3.c La pieza nueva responde a la consulta que la justificó.
  if (o.consultaObjetivo && o.consultaObjetivo.trim().length > 3 && !cubreConcepto(o.h1, o.consultaObjetivo)) {
    bloqueantes.push(
      `el artículo no responde a la consulta que lo justificó («${o.consultaObjetivo}»): el H1 habla de otra cosa`,
    );
  }

  // 4. Respuesta directa en el primer párrafo: entre 25 y 90 palabras y nombrar
  //    la consulta. Es lo que se lee en el snippet y lo que responde el AEO.
  const primero = primerParrafo(o.html);
  if (!primero) {
    bloqueantes.push('no hay un primer párrafo de al menos 25 palabras después del H1');
  } else {
    const palabras = primero.split(' ').length;
    if (palabras > 90) avisos.push(`el primer párrafo tiene ${palabras} palabras: una respuesta directa pide 25-90`);
    if (!cubreConcepto(primero, o.keyword)) {
      bloqueantes.push(`el primer párrafo no responde con la keyword «${o.keyword}»: debe nombrarla`);
    }
  }

  // 5. Algo que solo se puede hacer con datos: tabla, cálculo o pasos
  //    numerados. Un artículo de impuestos sin ninguno de los tres es prosa.
  const hayTabla = contar(o.html, 'table') > 0;
  const hayCalculo = /(\d[\d.,]*\s*%|=\s*\d|×\s*\d)/.test(textoConSignos(o.html));
  const hayPasos = contar(o.html, 'ol') > 0;
  if (!hayTabla && !hayCalculo && !hayPasos) {
    bloqueantes.push('no hay tabla, cálculo ni pasos numerados: el artículo no aporta nada que no esté ya en texto');
  }

  // 6. Al menos una fuente externa: la autoridad no se reclama, se enlaza.
  const enlaces = [...o.html.matchAll(/href="(https?:\/\/[^"]+)"/gi)].map((m) => m[1] ?? '');
  const externos = enlaces.filter((u) => {
    try {
      return !INTERNO.test(new URL(u).hostname);
    } catch {
      return false;
    }
  });
  if (externos.length === 0) {
    if (o.fuenteExternaOpcional) {
      avisos.push('no enlaza ninguna fuente externa: este tema no tiene portal oficial en el catálogo, así que la referencia es recomendada y no bloquea');
    } else {
      bloqueantes.push('no enlaza ninguna fuente externa: falta la referencia oficial');
    }
  }

  // 6.b La asignación del brief se cumple o no se publica: si una secundaria se
  //     prometió en una sección y no está ahí, el artículo quedó a medias.
  for (const asig of o.asignaciones ?? []) {
    const texto = textoDeSeccion(o.html, asig.h2);
    if (!texto) {
      bloqueantes.push(`falta la sección «${asig.h2}» que el brief fijó para "${asig.keywords.join('", "')}"`);
      continue;
    }
    for (const k of asig.keywords) {
      // Si la keyword ya está en el título de la sección, la sección la cumple:
      // exigirla otra vez dentro del texto tumbaba artículos correctos (27-11:
      // «tabla de salario mínimo … gaceta oficial» no aparecía literal en el
      // cuerpo de una sección que se titulaba exactamente así).
      const enElTitulo = cubreConcepto(asig.h2, k, 0.75);
      if (!enElTitulo && !cubreConcepto(texto, k, 0.6)) {
        bloqueantes.push(`la keyword «${k}» no aparece ni en el título de su sección «${asig.h2}» ni en su texto`);
      }
    }
  }

  // 7. Las secundarias tienen que existir en el cuerpo. Dónde va cada una lo
  //    fija el brief; aquí solo se comprueba que no se quedaron fuera.
  const cuerpo = norm(o.html);
  for (const sec of o.secundarias ?? []) {
    if (sec.trim() && !cubreConcepto(cuerpo, sec, 0.8)) {
      avisos.push(`la keyword secundaria «${sec}» no aparece en el cuerpo`);
    }
  }

  return { bloqueantes, avisos };
}
