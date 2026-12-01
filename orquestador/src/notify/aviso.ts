/**
 * Formato único de los avisos del pipeline IE.
 *
 * El aviso es la única superficie que ve quien opera el agente: si no dice qué
 * se hizo, sobre qué URL, con qué calidad y qué quedó pendiente, obliga a abrir
 * WordPress para averiguarlo. Por eso vive aquí, con pruebas, y no repartido en
 * plantillas dentro del ciclo.
 *
 * Reglas de honestidad:
 * - Nada de secciones vacías ni «0/0»: si un dato no existe, la línea no va.
 * - El semáforo sale de compuertas medidas, no de una impresión.
 * - El pie siempre lleva fecha, pipeline y tarea: sin eso no se puede cruzar el
 *   aviso con el estado en disco.
 */

export type Calidad = {
  /** Compuertas que impiden publicar: integridad, validación, completitud, SEO bloqueante, fuentes. */
  criticos: { pasan: number; total: number };
  /** Chequeos que degradan pero no bloquean. */
  importantes: { pasan: number; total: number };
  seo: number | null;
  aeo: number | null;
  palabras: number;
  faqs: number;
};

export type Porque = {
  cola: string;
  consulta: string;
  impresiones: number;
  ctr: number;
  posicion: number;
  potencial: number;
  motivo: string;
};

export type Resultado =
  | 'publicado'
  | 'borrador'
  | 'sin-cambios'
  | 'fallo';

export type DatosTrabajo = {
  mercado: string;
  resultado: Resultado;
  esNuevo: boolean;
  titulo: string;
  slug: string;
  url: string | null;
  editUrl: string | null;
  alcance: string;
  cambio: string;
  porque: Porque;
  calidad: Calidad;
  fuentes: string[];
  /** Lead magnet que el brief propone construir (no se promete en el artículo). */
  herramientaPropuesta?: string;
  /**
   * Por qué la pieza queda en borrador y no publicada (autopublicación apagada,
   * semáforo por debajo del umbral, `--borrador`). Sin esto el operador ve
   * «borrador» y no sabe si es una decisión o un fallo.
   */
  motivoBorrador?: string;
  /** Consumo de proveedores de pago en esta corrida (Ahrefs), si hubo. */
  datos?: string | null;
  /**
   * Lo que devuelve la URL pública leída como un visitante (título, meta,
   * canonical, noindex, H1). Solo viaja cuando se publicó de verdad.
   */
  postflight?: { ok: boolean; estadoHttp: number; errores: string[]; avisos: string[] } | null;
  rankMath: { escrito: boolean; titulo: string; descripcion: string; keyword: string };
  etiquetas: number[];
  categoria: string | null;
  error: string | null;
  tokens: { entrada: number; salida: number; razonamiento: number };
  tarea: string;
  cuando: Date;
  pipeline: string;
};

export type DatosSinAccion = {
  mercado: string;
  /** Título de la página, si se conoce. Si no, el aviso empieza por la URL. */
  titulo?: string;
  motivo: string;
  url: string | null;
  consulta: string;
  embudo: string;
  pendientes: string[];
  novedades: string[];
  /** Líneas del calendario editorial (temporadas y fechas que se repiten). */
  temporada?: string[];
  /** Prioridades editoriales del mercado (encargos con fecha y su validación). */
  prioridades?: string[];
  tokens: number;
  tarea: string;
  cuando: Date;
  pipeline: string;
};

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** `11/11/2026 14:37`, en hora local del servidor (la misma del cron). */
export function fechaCorta(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()} ${hh}:${mi}`;
}

/** `11 nov 2026` — para líneas de contexto, sin hora. */
export function fechaLarga(d: Date): string {
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`;
}

const miles = (n: number): string => Math.round(n).toLocaleString('es-MX');
const pct = (n: number): string => `${(n * 100).toFixed(2)} %`;

export type Semaforo = {
  nivel: 'verde' | 'amarillo' | 'rojo';
  icono: string;
  texto: string;
  detalle: string;
};

/**
 * 🟢 si pasaron todas las compuertas, 🟡 si publicó con avisos o sin fuente
 * verificada, 🔴 si no se publicó o hay un bloqueante.
 */
export function semaforo(d: {
  resultado: Resultado;
  criticos: { pasan: number; total: number };
  importantes: { pasan: number; total: number };
  fuentes: string[];
}): Semaforo {
  if (d.resultado === 'fallo' || d.criticos.pasan < d.criticos.total) {
    const faltan = d.criticos.total - d.criticos.pasan;
    return {
      nivel: 'rojo',
      icono: '🔴',
      texto: 'ROJO',
      detalle: d.resultado === 'fallo' ? 'no se publicó' : `${faltan} compuerta(s) crítica(s) sin pasar`,
    };
  }
  const pendientes =
    d.importantes.total - d.importantes.pasan + (d.fuentes.length === 0 ? 1 : 0) + (d.resultado === 'sin-cambios' ? 1 : 0);
  if (pendientes > 0) {
    return {
      nivel: 'amarillo',
      icono: '🟡',
      texto: 'AMARILLO',
      detalle:
        d.fuentes.length === 0
          ? 'publicado, pero sin fuente oficial verificada — revísalo'
          : pendientes === 1
            ? 'hay 1 punto por revisar'
            : `hay ${pendientes} puntos por revisar`,
    };
  }
  return { nivel: 'verde', icono: '🟢', texto: 'VERDE', detalle: 'pasó todas las compuertas' };
}

function cabecera(d: DatosTrabajo): string {
  if (d.resultado === 'fallo') return `IE ${d.mercado.toUpperCase()} · No se publicó`;
  if (d.resultado === 'sin-cambios') return `IE ${d.mercado.toUpperCase()} · Sin cambios`;
  if (d.resultado === 'borrador') return `IE ${d.mercado.toUpperCase()} · Borrador listo para revisar`;
  if (d.esNuevo) return `IE ${d.mercado.toUpperCase()} · Artículo nuevo publicado`;
  return `IE ${d.mercado.toUpperCase()} · Artículo actualizado en vivo`;
}

function lineaEstado(d: DatosTrabajo): string {
  if (d.resultado === 'fallo') return `Estado: NO PUBLICADO — ${d.error ?? 'sin detalle'}`;
  if (d.resultado === 'sin-cambios') return 'Estado: SIN CAMBIOS EN WORDPRESS — no se escribió nada';
  if (d.resultado === 'borrador') return 'Estado: BORRADOR — no público; revísalo antes de publicar';
  if (d.esNuevo) return 'Estado: PUBLICADO — URL nueva, sin tocar ninguna entrada existente';
  return 'Estado: PUBLICADO — el cambio ya está en la URL de siempre';
}

function lineaCambio(d: DatosTrabajo): string {
  if (d.resultado === 'fallo') return d.error ?? 'No se escribió nada en WordPress.';
  const c = d.cambio.trim();
  if (d.esNuevo) return `✅ Artículo nuevo de ${miles(d.calidad.palabras)} palabras, con su portada y su infografía. ${c}`.trim();
  if (d.resultado === 'borrador') return `📝 Borrador con ${miles(d.calidad.palabras)} palabras. ${c}`.trim();
  return `✅ Cambio aplicado al artículo vivo, sin URL nueva. ${c}`.trim();
}

export function avisoTrabajo(d: DatosTrabajo): string {
  const s = semaforo({ resultado: d.resultado, criticos: d.calidad.criticos, importantes: d.calidad.importantes, fuentes: d.fuentes });
  const lineas: string[] = [cabecera(d), '', d.titulo, `Slug: ${d.slug}`, lineaEstado(d), `Semáforo QA: ${s.icono} ${s.texto} — ${s.detalle}`];

  const porque: string[] = [];
  if (d.porque.cola) porque.push(`· Cola: ${d.porque.cola}`);
  if (d.porque.impresiones > 0) {
    const base = `· GSC: ${miles(d.porque.impresiones)} impresiones · CTR ${pct(d.porque.ctr)} · pos ${d.porque.posicion.toFixed(1)}`;
    porque.push(
      d.porque.potencial > 0 ? `${base} · potencial ≈ ${miles(d.porque.potencial)} clics/mes` : base,
    );
  }
  if (d.porque.motivo) porque.push(`· Motivo: ${d.porque.motivo}`);
  if (porque.length > 0) lineas.push('', 'Por qué este artículo y no otro:', ...porque);
  if (d.herramientaPropuesta) {
    lineas.push('', 'Lead magnet propuesto:', d.herramientaPropuesta, '(no se menciona en el artículo hasta que exista)');
  }

  const c = d.calidad;
  const qa = [`${c.criticos.pasan}/${c.criticos.total} críticos`, `${c.importantes.pasan}/${c.importantes.total} importantes`];
  if (c.seo !== null) qa.push(`SEO ${c.seo}/100`);
  if (c.aeo !== null) qa.push(`AEO ${c.aeo}/100`);
  qa.push(`${miles(c.palabras)} palabras`);
  if (c.faqs > 0) qa.push(`${c.faqs} FAQ`);
  lineas.push('', `Control de calidad: ${qa.join(' · ')}`);

  lineas.push('', lineaCambio(d));
  if (d.resultado === 'borrador' && d.motivoBorrador) {
    lineas.push(`Por qué queda en borrador: ${d.motivoBorrador}`);
  }
  if (d.fuentes.length > 0) lineas.push(`Fuentes oficiales: ${d.fuentes.join(' · ')}`);
  if (d.datos) lineas.push(`Datos de pago: ${d.datos}`);
  if (d.postflight) {
    const pf = d.postflight;
    if (pf.ok) {
      lineas.push('', `Revisado en la URL: lo publicado coincide con el aviso (HTTP ${pf.estadoHttp}).`);
      if (pf.avisos.length > 0) lineas.push('Diferencias menores:', ...pf.avisos.map((a) => `- ${a}`));
    } else {
      lineas.push(
        '',
        '⚠️ La URL no muestra lo que se publicó:',
        ...pf.errores.map((e) => `- ${e}`),
        ...(pf.avisos.length > 0 ? ['Diferencias menores:', ...pf.avisos.map((a) => `- ${a}`)] : []),
      );
    }
  }
  if (d.editUrl) lineas.push('', `Editar: ${d.editUrl}`);
  if (d.url && d.resultado === 'publicado') lineas.push(`URL pública: ${d.url}`);

  if (d.resultado !== 'fallo') {
    const seo: string[] = ['', 'SEO en Rank Math (automático, nada que pegar a mano):'];
    if (d.rankMath.escrito) {
      seo.push(`Título SEO: ${d.rankMath.titulo}`, `Meta descripción: ${d.rankMath.descripcion}`, `Focus keyword: ${d.rankMath.keyword}`);
    } else {
      seo.push('NO se guardó — la entrada quedó sin meta título, meta descripción ni keyword foco.');
    }
    if (d.etiquetas.length > 0) seo.push(`Etiquetas (IDs): ${d.etiquetas.join(', ')}`);
    if (d.categoria) seo.push(`Categoría: ${d.categoria}`);
    lineas.push(...seo);
  }

  lineas.push(
    '',
    `${fechaCorta(d.cuando)} · ${d.pipeline} · tarea ${d.tarea}`,
    `Tokens: ${miles(d.tokens.entrada + d.tokens.salida)} (entrada ${miles(d.tokens.entrada)} · salida ${miles(d.tokens.salida)}${d.tokens.razonamiento > 0 ? ` · razonamiento ${miles(d.tokens.razonamiento)}` : ''})`,
  );
  return lineas.join('\n');
}

export function avisoSinAccion(d: DatosSinAccion): string {
  const lineas = [
    `IE ${d.mercado.toUpperCase()} · Sin acción`,
    '',
    ...(d.titulo ? [d.titulo] : []),
    ...(d.url ? [`URL: ${d.url}`] : []),
    `Consulta: «${d.consulta}» · embudo ${d.embudo}`,
    '',
    d.motivo,
  ];
  if (d.novedades.length > 0) lineas.push('', 'Novedades oficiales:', ...d.novedades.map((n) => `· ${n}`));
  // El calendario va aparte de las novedades: una fecha que se repite cada año
  // no es una norma nueva, y mezclarlas hacía creer que el radar no veía nada.
  if ((d.temporada ?? []).length > 0) lineas.push('', 'Calendario editorial:', ...(d.temporada ?? []).map((t) => `· ${t}`));
  if ((d.prioridades ?? []).length > 0) lineas.push('', 'Prioridades editoriales:', ...(d.prioridades ?? []));
  if (d.pendientes.length > 0) lineas.push('', 'Qué queda por hacer:', ...d.pendientes);
  lineas.push('', `${fechaCorta(d.cuando)} · ${d.pipeline} · tarea ${d.tarea}`, `Tokens: ${miles(d.tokens)}`);
  return lineas.join('\n');
}
