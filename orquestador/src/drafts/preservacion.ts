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
      assetId: `tabla-${sha(trozo)}`,
      tipo: 'TABLA',
      politica: 'PROTECTED',
      hash: sha(trozo),
      ...(encabezadoEn(m.index ?? 0) ? { encabezado: encabezadoEn(m.index ?? 0) as string } : {}),
      muestra: `${(trozo.match(/<tr/gi) ?? []).length} filas · ${texto(trozo).slice(0, 60)}`,
    });
  }

  // Herramientas incrustadas: iframes, formularios, shortcodes.
  for (const m of html.matchAll(/<iframe[\s\S]*?<\/iframe>|<form[\s\S]*?<\/form>|\[[a-z_]{3,}[^\]]*\]/gi)) {
    const trozo = m[0];
    const tipo: TipoActivo = /^<form/i.test(trozo) ? 'FORMULARIO' : /^</i.test(trozo) ? 'HERRAMIENTA' : 'HERRAMIENTA';
    activos.push({
      assetId: `herramienta-${sha(trozo)}`,
      tipo,
      politica: 'PROTECTED',
      hash: sha(trozo),
      muestra: texto(trozo).slice(0, 60) || trozo.slice(0, 60),
    });
  }

  // Enlaces oficiales: fuentes y citas normativas.
  for (const m of html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = m[1] ?? '';
    if (!DOMINIOS_OFICIALES.test(url)) continue;
    activos.push({
      assetId: `fuente-${sha(url)}`,
      tipo: 'ENLACE_OFICIAL',
      politica: 'PROTECTED',
      hash: sha(url),
      muestra: texto(m[2] ?? '').slice(0, 60),
      enlace: url,
    });
  }

  // Imágenes con contenido funcional (capturas de trámites).
  for (const m of html.matchAll(/<img[^>]*>/gi)) {
    activos.push({
      assetId: `imagen-${sha(m[0])}`,
      tipo: 'IMAGEN',
      politica: 'PRESERVE_BY_DEFAULT',
      hash: sha(m[0]),
      muestra: (/alt="([^"]*)"/i.exec(m[0])?.[1] ?? 'imagen sin alt').slice(0, 60),
    });
  }

  // Listas que funcionan como checklist o pasos.
  for (const m of html.matchAll(/<(ul|ol)[\s\S]*?<\/\1>/gi)) {
    const trozo = m[0];
    const items = (trozo.match(/<li/gi) ?? []).length;
    if (items < 3) continue;
    activos.push({
      assetId: `lista-${sha(trozo)}`,
      tipo: 'LISTA',
      politica: 'PRESERVE_BY_DEFAULT',
      hash: sha(trozo),
      ...(encabezadoEn(m.index ?? 0) ? { encabezado: encabezadoEn(m.index ?? 0) as string } : {}),
      muestra: `${items} elementos · ${texto(trozo).slice(0, 50)}`,
    });
  }

  // Bloques que no reconocemos: se protegen siempre.
  for (const m of html.matchAll(/<!-- wp:[a-z/-]+[\s\S]*?<!-- \/wp:[a-z/-]+ -->/gi)) {
    const trozo = m[0];
    if (/wp:(table|image|list|embed)/i.test(trozo)) continue;
    activos.push({
      assetId: `desconocido-${sha(trozo)}`,
      tipo: 'BLOQUE_DESCONOCIDO',
      politica: 'UNKNOWN_PROTECTED',
      hash: sha(trozo),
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
