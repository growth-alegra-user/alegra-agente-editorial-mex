/**
 * Etapa 2 — Auditoría on-page.
 *
 * Es la capa `on-page-seo-auditor` aplicada a UNA url. Determinista: cada
 * hallazgo sale de una cuenta que se puede reproducir, no de una impresión.
 *
 * Lo que esta etapa NO puede afirmar sin datos de pago (y lo dice):
 * competencia en la SERP, AI Overview, PAA y formato dominante. DataForSEO está
 * prohibido en el pipeline; Ahrefs se usa en la selección diaria, no aquí.
 */

import type { ContenidoVivo, EvidenciaEtapa1 } from './estrategia.ts';

export type Gravedad = 'ALTA' | 'MEDIA' | 'BAJA';

export type Hallazgo = {
  id: string;
  gravedad: Gravedad;
  detalle: string;
  /** Qué hacer, en una línea. */
  accion: string;
};

export type AuditoriaOnPage = {
  url: string;
  keyword: {
    principal: string | null;
    /** Por qué esa y no otra: impresiones que sostiene. */
    motivo: string;
    secundarias: Array<{ query: string; impresiones: number; posicion: number }>;
    impresionesPrincipal: number;
    posicionPrincipal: number;
  };
  entidades: {
    presentes: string[];
    faltantes: string[];
  };
  hallazgos: Hallazgo[];
  /** Sin datos de pago no hay lectura competitiva: se declara. */
  noVerificable: string[];
  kpi: { impresiones: number; clics: number; posicion: number; revisionDias: number };
};

/**
 * Entidades que el tema fiscal mexicano exige. No es una lista de keywords: es el
 * vocabulario mínimo para que el texto hable como el sector.
 */
const ENTIDADES: Record<string, string[]> = {
  mx: ['SAT', 'CFDI', 'CFDI 4.0', 'RFC', 'CSD', 'CFF', 'RMF', 'IVA', 'ISR', 'RESICO', 'IMSS', 'INFONAVIT', 'DOF', 'UMA', 'e.firma'],
  pa: ['DGI', 'RUC', 'NIT', 'ITBMS', 'CAFE', 'SFEP', 'MEF', 'DGI e-Tax'],
  ve: ['SENIAT', 'RIF', 'IVA', 'ISLR', 'IGTF', 'Gaceta Oficial', 'Providencia', 'Unidad Tributaria'],
};

/**
 * Entidades cuyo núcleo debe estar siempre. El resto del diccionario se informa
 * como contexto, pero su ausencia no es un hallazgo: un artículo de facturación
 * no tiene por qué hablar de IMSS o INFONAVIT.
 */
const NUCLEO: Record<string, string[]> = {
  mx: ['SAT', 'CFDI', 'RFC'],
  pa: ['DGI', 'RUC', 'ITBMS'],
  ve: ['SENIAT', 'RIF', 'IVA'],
};

/** Dominios que cuentan como fuente oficial en cada mercado. */
const OFICIALES: Record<string, RegExp> = {
  mx: /(sat\.gob\.mx|dof\.gob\.mx|gob\.mx)/i,
  pa: /(dgi\.mef\.gob\.pa|mef\.gob\.pa|gacetaoficial\.gob\.pa|css\.gob\.pa|panamadigital\.gob\.pa)/i,
  ve: /(seniat\.gob\.ve|bcv\.org\.ve|imprenta\.gob\.ve|asambleanacional\.gob\.ve)/i,
};

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const textoPlano = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * El primer parrafo del articulo, no el primero del HTML: antes del H1 vienen
 * migas, avisos y bloques de "resume con IA" que hacian saltar el chequeo de la
 * keyword como falso positivo.
 */
export function primerParrafo(html: string): string {
  const desdeH1 = html.search(/<h1\b/i);
  const cuerpo = desdeH1 >= 0 ? html.slice(desdeH1) : html;
  for (const m of cuerpo.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = textoPlano(m[1] ?? '');
    if (t.length >= 80) return t;
  }
  return '';
}

export function h1De(html: string, respaldo: string): string {
  const m = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  return m ? textoPlano(m[1] ?? '') : respaldo;
}

/**
 * La keyword dueña es la consulta que más impresiones sostiene la URL, TAL COMO
 * la busca la gente. Si trae año, se usa con año: es la consulta que Google
 * premia y la que gana autoridad año a año. No se normaliza ni se recorta.
 *
 * Se descartan las consultas de marca («alegra prueba gratis») y las de una sola
 * impresión: no son el tema de la página.
 */
export function elegirKeywords(ev: EvidenciaEtapa1): AuditoriaOnPage['keyword'] {
  const total = ev.consultas.reduce((a, c) => a + c.impresiones, 0);
  // La misma consulta puede venir en dos filas (dos URLs del blog con barra
  // distinta): se suma y se queda la formulación de la que más impresiones trae.
  const porConsulta = new Map<string, { query: string; clics: number; impresiones: number; posicion: number; peso: number }>();
  for (const c of ev.consultas) {
    const clave = norm(c.query);
    const prev = porConsulta.get(clave);
    if (prev) {
      prev.clics += c.clics;
      prev.impresiones += c.impresiones;
      prev.peso += c.posicion * c.impresiones;
      if (c.impresiones > 0) prev.posicion = prev.peso / prev.impresiones;
    } else {
      porConsulta.set(clave, { query: c.query, clics: c.clics, impresiones: c.impresiones, posicion: c.posicion, peso: c.posicion * c.impresiones });
    }
  }
  const orden = [...porConsulta.values()]
    .filter((c) => c.impresiones >= 5 && !/alegra/i.test(c.query))
    .sort((a, b) => b.impresiones - a.impresiones);
  const principal = orden[0] ?? null;
  const secundarias = orden.slice(1, 4).map((c) => ({ query: c.query, impresiones: c.impresiones, posicion: c.posicion }));
  return {
    principal: principal?.query ?? null,
    impresionesPrincipal: principal?.impresiones ?? 0,
    posicionPrincipal: principal?.posicion ?? 0,
    motivo: principal
      ? `sostiene ${Math.round(principal.impresiones)} de ${Math.round(total)} impresiones de la URL (${total > 0 ? Math.round((principal.impresiones / total) * 100) : 0} %), con la formulación que usa Google`
      : 'la URL no tiene consultas con impresiones: no hay keyword dueña que defender',
    secundarias,
  };
}

/**
 * Cobertura por palabras: en el H1 y en el primer parrafo manda el concepto, no
 * la frase literal. «Actualizar tu regimen fiscal en el SAT» cubre «cambiar
 * regimen fiscal sat» aunque no la diga palabra por palabra. En el titulo, en
 * cambio, si se exige la frase: es lo que se va a corregir y lo que Rank Math
 * comprueba.
 */
const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'en', 'mi', 'tu', 'y', 'o', 'para', 'por', 'con', 'que', 'los', 'las', 'un', 'una', 'al', 'lo', 'se', 'su']);

export function cubreConcepto(texto: string, keyword: string, minimo = 0.7): boolean {
  const significativas = norm(keyword)
    .split(' ')
    .filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w));
  if (significativas.length === 0) return norm(texto).includes(norm(keyword));
  const t = norm(texto);
  const presentes = significativas.filter((w) => t.includes(w)).length;
  return presentes / significativas.length >= minimo;
}

export function auditarOnPage(opts: {
  ev: EvidenciaEtapa1;
  html: string;
  /** Título del post en WordPress. */
  title: string;
  /** Año que debe estar vigente en el mercado. */
  anioVigente: number;
  contenido?: ContenidoVivo | null;
}): AuditoriaOnPage {
  const { ev, html } = opts;
  const mercado = ev.market;
  const texto = textoPlano(html);
  const h1 = h1De(html, opts.title);
  const primer = primerParrafo(html);
  const keyword = elegirKeywords(ev);
  const kw = keyword.principal ?? '';
  const hallazgos: Hallazgo[] = [];

  // Entidades presentes y faltantes sobre el texto completo.
  const dicc = ENTIDADES[mercado] ?? [];
  const presentes = dicc.filter((e) => norm(texto).includes(norm(e)));
  const faltantes = dicc.filter((e) => !norm(texto).includes(norm(e)));

  const c = opts.contenido ?? ev.contenido;
  const palabras = c?.palabras ?? texto.split(/\s+/).filter(Boolean).length;

  if (kw) {
    if (!norm(opts.title).includes(norm(kw))) {
      hallazgos.push({
        id: 'keyword_no_en_titulo',
        gravedad: 'ALTA',
        detalle: `«${kw}» no aparece en el título del post`,
        accion: `reescribir el meta título con «${kw}» sin tocar el H1`,
      });
    }
    if (!cubreConcepto(h1, kw)) {
      hallazgos.push({
        id: 'keyword_no_en_h1',
        gravedad: 'MEDIA',
        detalle: `«${kw}» no aparece en el H1 («${h1.slice(0, 70)}»)`,
        accion: 'revisar si el H1 sigue representando la intención dominante; si sí, se conserva',
      });
    }
    if (primer && !cubreConcepto(primer, kw)) {
      hallazgos.push({
        id: 'keyword_no_en_primer_parrafo',
        gravedad: 'MEDIA',
        detalle: `«${kw}» no aparece en el primer párrafo`,
        accion: 'abrir con una respuesta directa que nombre la consulta',
      });
    }
  }

  if ((c?.tablas ?? 0) === 0 && (c?.elementosLista ?? 0) >= 6 && palabras >= 1500) {
    hallazgos.push({
      id: 'sin_tabla_en_contenido_enumerable',
      gravedad: 'ALTA',
      detalle: `${palabras} palabras, ${c?.elementosLista} elementos de lista y 0 tablas`,
      accion: 'convertir el listado en tabla (práctica · qué prohíbe · fundamento · consecuencia)',
    });
  }

  if (opts.title.length > 70) {
    hallazgos.push({
      id: 'titulo_largo',
      gravedad: 'MEDIA',
      detalle: `el título del post tiene ${opts.title.length} caracteres (se recorta cerca de 60-70)`,
      accion: 'acortar el meta título; el H1 puede quedarse',
    });
  }

  if (!OFICIALES[mercado]?.test(html)) {
    hallazgos.push({
      id: 'sin_fuente_oficial',
      gravedad: 'ALTA',
      detalle: 'el artículo no enlaza a ninguna fuente oficial del mercado',
      accion: 'citar el organismo y el fundamento; la fuente la añade el sistema si está verificada',
    });
  }

  const internos = c?.enlacesInternos ?? 0;
  const externos = c?.enlacesExternos ?? 0;
  if (internos > 0 && externos > internos * 2) {
    hallazgos.push({
      id: 'enlaces_desequilibrados',
      gravedad: 'MEDIA',
      detalle: `${internos} enlaces internos frente a ${externos} externos`,
      accion: 'añadir enlaces al clúster propio: la pieza debe empujar otras URLs del blog',
    });
  }

  const anioViejo = [...texto.matchAll(/\b(20[12]\d)\b/g)].map((m) => Number(m[1])).filter((a) => a < opts.anioVigente);
  if (anioViejo.length > 0 && !texto.includes(String(opts.anioVigente))) {
    hallazgos.push({
      id: 'anio_desactualizado',
      gravedad: 'ALTA',
      detalle: `menciona ${[...new Set(anioViejo)].join(', ')} y no ${opts.anioVigente}`,
      accion: `actualizar cifras y fechas al año vigente (${opts.anioVigente})`,
    });
  }

  if (!/preguntas frecuentes|faq/i.test(texto) && palabras >= 2000) {
    hallazgos.push({
      id: 'sin_faq',
      gravedad: 'MEDIA',
      detalle: 'no hay bloque de preguntas frecuentes',
      accion: 'añadir 4-5 preguntas conversacionales con respuesta directa',
    });
  }

  const nucleo = NUCLEO[mercado] ?? [];
  const nucleoAusente = nucleo.filter((e) => !norm(texto).includes(norm(e)));
  if (nucleoAusente.length > 0) {
    hallazgos.push({
      id: 'entidades_nucleo_ausentes',
      gravedad: 'ALTA',
      detalle: `falta vocabulario imprescindible del tema: ${nucleoAusente.join(', ')}`,
      accion: 'nombrarlas donde aporten precisión, no como lista suelta',
    });
  }

  const orden: Record<Gravedad, number> = { ALTA: 0, MEDIA: 1, BAJA: 2 };
  hallazgos.sort((a, b) => orden[a.gravedad] - orden[b.gravedad]);

  return {
    url: ev.url,
    keyword,
    entidades: { presentes, faltantes },
    hallazgos,
    noVerificable: [
      'competencia y formato dominante en la SERP (requiere datos de pago: no se consultan)',
      'AI Overview y People Also Ask (idem)',
      'volumen de búsqueda de las consultas (Search Console solo muestra las impresiones propias)',
    ],
    kpi: {
      impresiones: Math.round(ev.consultas.reduce((a, c) => a + c.impresiones, 0)),
      clics: Math.round(ev.consultas.reduce((a, c) => a + c.clics, 0)),
      posicion: ev.consultas.length > 0 ? ev.consultas.reduce((a, c) => a + c.posicion * c.impresiones, 0) / Math.max(1, ev.consultas.reduce((a, c) => a + c.impresiones, 0)) : 0,
      revisionDias: 45,
    },
  };
}

export function renderAuditoria(a: AuditoriaOnPage, title: string): string {
  const filas = a.hallazgos.length
    ? a.hallazgos.map((h) => `| ${h.gravedad} | \`${h.id}\` | ${h.detalle} | ${h.accion} |`)
    : ['| — | — | sin desajustes medibles | — |'];

  return [
    '## ETAPA 2 — Auditoría on-page',
    '',
    '### Keyword',
    '',
    '| Rol | Término | Impresiones 90 d | Posición |',
    '|---|---|---|---|',
    a.keyword.principal
      ? `| **Principal (dueña)** | \`${a.keyword.principal}\` | ${Math.round(a.keyword.impresionesPrincipal)} | ${a.keyword.posicionPrincipal.toFixed(1)} |`
      : '| **Principal (dueña)** | ninguna: la URL no tiene consultas | — | — |',
    ...a.keyword.secundarias.map((s) => `| Secundaria | \`${s.query}\` | ${Math.round(s.impresiones)} | ${s.posicion.toFixed(1)} |`),
    '',
    `Motivo de la principal: ${a.keyword.motivo}.`,
    '',
    '### Entidades',
    '',
    `- **Presentes:** ${a.entidades.presentes.join(' · ') || 'ninguna'}`,
    `- **Faltantes:** ${a.entidades.faltantes.join(' · ') || 'ninguna'}`,
    '',
    '### Desajustes',
    '',
    '| Gravedad | Código | Detalle | Acción |',
    '|---|---|---|---|',
    ...filas,
    '',
    '### Lo que no se puede verificar sin datos de pago',
    '',
    ...a.noVerificable.map((n) => `- ${n}`),
    '',
    '### KPI',
    '',
    `Impresiones ${a.kpi.impresiones} · clics ${a.kpi.clics} · posición ${a.kpi.posicion.toFixed(1)} → revisión a ${a.kpi.revisionDias} días.`,
    '',
    `H1 actual: «${title}».`,
  ].join('\n');
}
