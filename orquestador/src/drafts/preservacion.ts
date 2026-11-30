/**
 * Contrato de preservación editorial.
 *
 * Una optimización debe ser acumulativa: se conserva todo lo valioso salvo que
 * exista evidencia y aprobación explícita para retirarlo. Todo aquí es
 * determinista: no llama al modelo.
 */

import { createHash } from 'node:crypto';

export type TipoActivo =
  | 'TABLA'
  | 'LISTA'
  | 'HERRAMIENTA'
  | 'FORMULARIO'
  | 'ENLACE_OFICIAL'
  | 'IMAGEN'
  | 'FAQ'
  | 'CALLOUT'
  | 'EJEMPLO_NUMERICO'
  | 'BLOQUE_DESCONOCIDO';

export type Politica = 'PROTECTED' | 'PRESERVE_BY_DEFAULT' | 'EDITABLE' | 'UNKNOWN_PROTECTED';

export type Activo = {
  assetId: string;
  tipo: TipoActivo;
  politica: Politica;
  hash: string;
  /** Encabezado bajo el que vive, si se puede deducir. */
  encabezado?: string;
  /** Texto corto para poder identificarlo en el diff. */
  muestra: string;
  enlace?: string;
};

const sha = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 12);

const texto = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/** Quita comentarios, normaliza atributos y espacios: marcado comparable. */
const marcado = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\s*=\s*/g, '=')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Descodifica las entidades que WordPress cambia al re-serializar. */
const sinEntidades = (s: string): string =>
  s
    // Numéricas primero: WordPress guarda `&` como `&#038;` y las tildes como
    // `&#8217;`, y sin esto el mismo texto da dos firmas distintas.
    .replace(/&#(x?)([0-9a-f]+);/gi, (_m, hex: string, num: string) => {
      const code = Number.parseInt(num, hex ? 16 : 10);
      return Number.isFinite(code) && code > 0 && code < 0x10000 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/**
 * Firma de un activo por su CONTENIDO, no por su marcado.
 *
 * WordPress re-serializa el contenido al guardar (comentarios de bloque,
 * entidades, atributos, saltos de línea). Si el id se calcula sobre el HTML
 * crudo, el mismo bloque cambia de id y el gate lo lee como «desapareció»:
 * bloquea la escritura, restaura el contenido y el trabajo se pierde aunque el
 * artículo esté intacto. Por eso el id depende de lo que el lector ve.
 */
const firma = (html: string): string => {
  const contenido = sinEntidades(texto(html));
  // Un bloque sin texto (iframe, formulario) se identifica por su marcado, que
  // también se normaliza para que el orden de atributos no cuente.
  return sha(contenido.length >= 12 ? contenido : marcado(html));
};

const DOMINIOS_OFICIALES =
  /(dgi\.mef\.gob\.pa|mef\.gob\.pa|gacetaoficial\.gob\.pa|sat\.gob\.mx|dof\.gob\.mx|seniat\.gob\.ve|bcv\.org\.ve|dgii\.gov\.do|hacienda\.go\.cr|dian\.gov\.co)/i;

/** Inventario estructurado de activos de una versión. */
export function inventarioActivos(html: string): Activo[] {
  const activos: Activo[] = [];
  const encabezados = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) => ({ pos: m.index ?? 0, t: texto(m[1] ?? '') }));
  const encabezadoEn = (pos: number): string | undefined => {
    const previos = encabezados.filter((h) => h.pos <= pos);
    return previos.length > 0 ? previos[previos.length - 1]?.t : undefined;
  };

  // Tablas: protectas, con su hash y su número de filas.
  for (const m of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const trozo = m[0];
    activos.push({
      assetId: `tabla-${firma(trozo)}`,
      tipo: 'TABLA',
      politica: 'PROTECTED',
      hash: firma(trozo),
      ...(encabezadoEn(m.index ?? 0) ? { encabezado: encabezadoEn(m.index ?? 0) as string } : {}),
      muestra: `${(trozo.match(/<tr/gi) ?? []).length} filas · ${texto(trozo).slice(0, 60)}`,
    });
  }

  // Herramientas incrustadas: iframes, formularios, shortcodes.
  for (const m of html.matchAll(/<iframe[\s\S]*?<\/iframe>|<form[\s\S]*?<\/form>|\[[a-z_]{3,}[^\]]*\]/gi)) {
    const trozo = m[0];
    const tipo: TipoActivo = /^<form/i.test(trozo) ? 'FORMULARIO' : /^</i.test(trozo) ? 'HERRAMIENTA' : 'HERRAMIENTA';
    activos.push({
      assetId: `herramienta-${firma(trozo)}`,
      tipo,
      politica: 'PROTECTED',
      hash: firma(trozo),
      muestra: texto(trozo).slice(0, 60) || trozo.slice(0, 60),
    });
  }

  // Enlaces oficiales: fuentes y citas normativas. La URL es la identidad.
  for (const m of html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = m[1] ?? '';
    if (!DOMINIOS_OFICIALES.test(url)) continue;
    const clave = sinEntidades(url).replace(/\/+$/, '');
    activos.push({
      assetId: `fuente-${sha(clave)}`,
      tipo: 'ENLACE_OFICIAL',
      politica: 'PROTECTED',
      hash: sha(clave),
      muestra: texto(m[2] ?? '').slice(0, 60),
      enlace: url,
    });
  }

  // Imágenes con contenido funcional (capturas de trámites). La identidad es el
  // src: el orden de atributos y el tamaño no cambian el activo.
  for (const m of html.matchAll(/<img[^>]*>/gi)) {
    const src = /src="([^"]+)"/i.exec(m[0])?.[1] ?? '';
    const clave = src ? sinEntidades(src) : marcado(m[0]);
    activos.push({
      assetId: `imagen-${sha(clave)}`,
      tipo: 'IMAGEN',
      politica: 'PRESERVE_BY_DEFAULT',
      hash: sha(clave),
      muestra: (/alt="([^"]*)"/i.exec(m[0])?.[1] ?? 'imagen sin alt').slice(0, 60),
    });
  }

  // Listas que funcionan como checklist o pasos.
  for (const m of html.matchAll(/<(ul|ol)[\s\S]*?<\/\1>/gi)) {
    const trozo = m[0];
    const items = (trozo.match(/<li/gi) ?? []).length;
    if (items < 3) continue;
    activos.push({
      assetId: `lista-${firma(trozo)}`,
      tipo: 'LISTA',
      politica: 'PRESERVE_BY_DEFAULT',
      hash: firma(trozo),
      ...(encabezadoEn(m.index ?? 0) ? { encabezado: encabezadoEn(m.index ?? 0) as string } : {}),
      muestra: `${items} elementos · ${texto(trozo).slice(0, 50)}`,
    });
  }

  // Bloques que no reconocemos: se protegen siempre.
  //
  // Menos dos: `wp:paragraph` y `wp:heading` son la prosa que el renderer escribe
  // a propósito. Protegerlos convertía cualquier reescritura en una pérdida
  // ("se perdió un bloque no reconocido: <texto del H2 viejo>") y por eso ninguna
  // intervención podía pasar por el gate: MX 30-11 murió en «publicación» por el
  // H2 de «Preguntas frecuentes sobre el Sorteo El Buen Fin 2026». Lo que se
  // pierde de prosa lo vigilan `gateLongitud` (25 % menos palabras) y las puertas
  // de contenido; lo que no se puede reescribir (acordeones, HTML de plugin,
  // shortcodes, incrustados) sigue protegido.
  for (const m of html.matchAll(/<!--\s*wp:([a-z0-9/_-]+)[\s\S]*?<!--\s*\/wp:\1\s*-->/gi)) {
    const trozo = m[0];
    const nombre = (m[1] ?? '').toLowerCase();
    // `wp:paragraph` y `wp:heading` son la prosa que el renderer escribe a
    // propósito: protegerlos hacía que cualquier reescritura contara como pérdida
    // y ninguna intervención podía pasar el gate. El resto (tablas, listas,
    // imágenes, incrustados, y los bloques de plugin como `group`, `columns`,
    // `details`, `html`, `shortcode`) sigue protegido.
    if (/^(table|image|list|embed|paragraph|heading)$/.test(nombre)) continue;
    if (/^wp:(table|image|list|embed)/i.test(trozo)) continue;
    activos.push({
      assetId: `desconocido-${firma(trozo)}`,
      tipo: 'BLOQUE_DESCONOCIDO',
      politica: 'UNKNOWN_PROTECTED',
      hash: firma(trozo),
      muestra: texto(trozo).slice(0, 60) || 'bloque de Gutenberg',
    });
  }

  return activos;
}

export type EstadoCambio =
  | 'PRESERVED'
  | 'UPDATED_WITH_EVIDENCE'
  | 'ADDED'
  | 'REMOVED_WITH_APPROVAL'
  | 'ASSET_REMOVAL_BLOCKED'
  | 'SOURCE_REMOVAL_BLOCKED'
  | 'UNKNOWN_BLOCK_CHANGE';

export type Bloqueo = {
  codigo: 'CONTENT_REGRESSION' | 'ASSET_REMOVAL_BLOCKED' | 'SOURCE_REMOVAL_BLOCKED' | 'UNKNOWN_BLOCK_CHANGE';
  activo: string;
  tipo: TipoActivo;
  detalle: string;
};

export type ResultadoGate = { bloqueado: boolean; bloqueos: Bloqueo[]; conservados: number; eliminados: number };

/** Palabras del texto visible (sin etiquetas) de un HTML. */
export function palabrasVisibles(html: string): number {
  return texto(html).split(/\s+/).filter(Boolean).length;
}

/**
 * Gate de longitud: un refresh NO puede recortar el artículo vivo.
 *
 * Conservar las tablas no basta: una intervención puede dejar intactos los
 * activos protegidos y, a la vez, borrar media pieza de prosa. El `antes` se
 * mide sobre lo que hay publicado (no sobre lo que declara el redactor).
 *
 * `umbral` es la fracción que se permite recortar (0,25 = 25 %). Una pieza de
 * menos de 200 palabras no se juzga: no hay nada que proteger.
 */
export function gateLongitud(
  antesHtml: string,
  despuesHtml: string,
  umbral = 0.25,
): { bloqueado: boolean; antes: number; despues: number; motivo?: string } {
  const antes = palabrasVisibles(antesHtml);
  const despues = palabrasVisibles(despuesHtml);
  if (antes < 200 || umbral <= 0) return { bloqueado: false, antes, despues };
  const minimo = Math.floor(antes * (1 - umbral));
  if (despues >= minimo) return { bloqueado: false, antes, despues };
  return {
    bloqueado: true,
    antes,
    despues,
    motivo: `el texto pasaría de ${antes} a ${despues} palabras (${Math.round((despues / antes) * 100)} % del original): un refresh no puede recortar más del ${Math.round(umbral * 100)} %`,
  };
}

/**
 * Gate de regresión: compara inventarios y bloquea la publicación cuando se
 * pierde un activo protegido, una fuente oficial o un bloque desconocido.
 */
export function gateRegresion(
  antes: Activo[],
  despues: Activo[],
  aprobados: string[] = [],
  umbralCaracteres = 0.25,
): ResultadoGate {
  const idsDespues = new Set(despues.map((a) => a.assetId));
  const bloqueos: Bloqueo[] = [];
  let conservados = 0;
  let eliminados = 0;

  for (const a of antes) {
    if (idsDespues.has(a.assetId)) {
      conservados += 1;
      continue;
    }
    if (aprobados.includes(a.assetId)) continue;
    eliminados += 1;

    if (a.tipo === 'ENLACE_OFICIAL') {
      bloqueos.push({
        codigo: 'SOURCE_REMOVAL_BLOCKED',
        activo: a.assetId,
        tipo: a.tipo,
        detalle: `se perdió una fuente oficial: ${a.enlace ?? a.muestra}`,
      });
    } else if (a.tipo === 'BLOQUE_DESCONOCIDO') {
      bloqueos.push({
        codigo: 'UNKNOWN_BLOCK_CHANGE',
        activo: a.assetId,
        tipo: a.tipo,
        detalle: `se perdió un bloque no reconocido: ${a.muestra}`,
      });
    } else {
      bloqueos.push({
        codigo: a.tipo === 'TABLA' || a.tipo === 'HERRAMIENTA' || a.tipo === 'FORMULARIO' ? 'ASSET_REMOVAL_BLOCKED' : 'CONTENT_REGRESSION',
        activo: a.assetId,
        tipo: a.tipo,
        detalle: `desapareció ${a.tipo.toLowerCase()}: ${a.muestra}`,
      });
    }
  }

  // `umbralCaracteres` se conserva por compatibilidad de firma. La longitud NO
  // se puede juzgar aquí (solo llegan activos): se comprueba con `gateLongitud`,
  // que recibe los dos HTML y corre en `escribirConGarantias`.
  void umbralCaracteres;
  return { bloqueado: bloqueos.length > 0, bloqueos, conservados, eliminados };
}

/** Snapshot estructurado: permite reconstruir, no solo guardar un string. */
export type Snapshot = {
  postId: number | null;
  url: string;
  slug: string;
  title: string;
  modifiedGmt: string;
  hash: string;
  caracteres: number;
  activos: Activo[];
  tomadoEn: string;
  html: string;
};

export function crearSnapshot(datos: {
  postId?: number;
  url: string;
  slug: string;
  title: string;
  modifiedGmt: string;
  html: string;
}): Snapshot {
  return {
    postId: datos.postId ?? null,
    url: datos.url,
    slug: datos.slug,
    title: datos.title,
    modifiedGmt: datos.modifiedGmt,
    hash: sha(datos.html),
    caracteres: datos.html.length,
    activos: inventarioActivos(datos.html),
    tomadoEn: new Date().toISOString(),
    html: datos.html,
  };
}

/** ¿Cambió el post entre el preflight y el momento de escribir? */
export function huboCambioExterno(snap: Snapshot, htmlActual: string): boolean {
  return sha(htmlActual) !== snap.hash;
}

/**
 * El trozo de HTML de un activo concreto, para poder reponerlo tal cual estaba.
 * Busca entre los mismos tipos que inventaría `inventarioActivos`, comparando
 * la firma del contenido: así se repone el activo exacto y no uno parecido.
 */
export function extraerActivo(html: string, assetId: string): string | null {
  const patrones = [
    /<table[\s\S]*?<\/table>/gi,
    /<(?:iframe|form)[\s\S]*?<\/(?:iframe|form)>/gi,
    /<[uo]l[\s\S]*?<\/[uo]l>/gi,
    /<img[^>]*>/gi,
  ];
  for (const re of patrones) {
    for (const m of html.matchAll(re)) {
      const trozo = m[0];
      if (inventarioActivos(trozo).some((a) => a.assetId === assetId)) return trozo;
    }
  }
  return null;
}
