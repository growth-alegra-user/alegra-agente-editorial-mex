#!/usr/bin/env node
/**
 * CICLO COMPLETO — detección → priorización → investigación oficial → brief →
 * artículo HTML → infografía → validación.
 *
 * Por defecto NO escribe en WordPress: deja todo en `data/propuestas/<slug>/`.
 * Publicar o crear borradores en el blog es un paso aparte y con aprobación.
 *
 * Uso:
 *   node scripts/ciclo.ts --market=mx [--max=6] [--forzar-slug=...] [--limpiar]
 */

import { join } from 'node:path';
import { appendFileSync, mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { loadEnv, getGscAccessToken, ROOT } from '../src/auth.ts';
import { getMarket, loadMarkets } from '../src/markets.ts';
import { wpConfigFor, fetchInventory } from '../src/connectors/wordpress.ts';
import { querySearchAnalytics } from '../src/connectors/gsc.ts';
import { reportingCutoff, windowEndingAt } from '../src/core/periods.ts';
import { normalizarUrl } from '../src/core/urls.ts';
import type { GscRow } from '../src/core/types.ts';
import { keywordOverview, lecturaDelSerp, matchingTerms, serpTop, type AhrefsKeyword, type SerpItem, type TerminoDemanda } from '../src/connectors/ahrefs.ts';
import { huecosDeDemanda } from '../src/jobs/demanda.ts';
import {
  cortar,
  estimarUnidades,
  guardarEstado,
  leerEstado,
  puedeGastar,
  registrar,
  resumenConsumo,
  topeDesdeEntorno,
  type EstadoAhrefs,
} from '../src/connectors/ahrefs-presupuesto.ts';
import {
  elegirTrabajoDelDia,
  elegirContinuo,
  evaluarUrl,
  mejorIntervencionDelMercado,
  motivoParaSaltar,
  pisablePorPotencial,
  potencialDePagina,
  resolverCanibalizacion,
  CONFIG_POR_DEFECTO,
  POTENCIAL_MINIMO,
  type Decision,
} from '../src/jobs/seleccion.ts';
import { construirPerfiles, marcarCanibalizacion } from '../src/jobs/atribucion.ts';
import { efectoDe } from '../src/pipeline/decidir.ts';
import { esAprobado, bloqueantesDe } from '../src/drafts/rankmath-score.ts';
import { crearSnapshot, gateRegresion, inventarioActivos } from '../src/drafts/preservacion.ts';
import { evaluarArticulo, resumenEvaluacion, type Evaluacion } from '../src/drafts/evaluacion.ts';
import { avisoSinAccion, avisoTrabajo } from '../src/notify/aviso.ts';
import { aplicarFormatoGuia, textoConservado } from '../src/drafts/paseFormato.ts';
import { actualizarCuerpo } from '../src/drafts/actualizarCuerpo.ts';
import { h1De } from '../src/editorial/auditoria.ts';
import { repararHastaAprobar } from '../src/drafts/autorreparacion.ts';
import { clasificarTipoEditorial, esTemaComparativo } from '../src/jobs/completitud.ts';
import { bloqueControles, cargarControles } from '../src/editorial/controles.ts';
import { avisosDescarte, bloquePrioridades, cargarPrioridades, prioridadParaTema, prioridadQueManda, prioridadesAlAviso } from '../src/editorial/prioridades.ts';
import { mezclarSecciones } from '../src/drafts/anexar.ts';
import { corregirIdentificador, explicarCorreccion } from '../src/editorial/identificadores.ts';
import { guardarPropuesta, lineaPropuesta, type PropuestaLeadMagnet } from '../src/editorial/lead-magnets.ts';
import { proponerHerramienta } from '../src/llm/herramienta.ts';
import { leerFuente } from '../src/jobs/fuentes.ts';
import { verificarArticulo } from '../src/drafts/afirmaciones.ts';
import { alcanceDeIntervencion } from '../src/drafts/alcance.ts';
import { agregarSeccion, bloquesNoRegenerables, dividirEnBloques, elegirBloque, reemplazarSeccion, renderSeccion } from '../src/drafts/editarBloque.ts';
import { reponerActivosPerdidos, type Recuperado } from '../src/drafts/recuperacion.ts';
import { disparadorDe, registrarFin, registrarInicio } from '../src/jobs/latido.ts';
import { archivoTokens, hoyIso, leerGastado, sumarGastado } from '../src/jobs/tokens.ts';
import { construirPareto, huecosDeContenido, marcarEstados } from '../src/jobs/pareto.ts';
import { colaDeCreacion, colaDeIntervencion, elegirTurno } from '../src/jobs/colas.ts';
import { fetchRevisions } from '../src/drafts/intervene.ts';
import { generateSeccion } from '../src/llm/seccion.ts';
import { generateTitleMeta } from '../src/llm/titulos.ts';
import { construirPlanEdicion, instruccionesPlan, validarPlanCumplido, type PlanEdicion } from '../src/drafts/planEdicion.ts';
import { UMBRAL_POTENCIAL, potencialClics } from '../src/jobs/decision.ts';
import { elegirRestauracion, explicarRestauracion, type EstadoUrlsRojas } from '../src/jobs/restauracion.ts';
import { buscarRota } from '../src/jobs/urlsRojas.ts';
import { evidenciaDesdeFilas } from '../src/editorial/evidencia.ts';
import { aplicarNovedades, consumirCreacion, type ConfigNovedades, type CreacionNovedad, type ResultadoRadar } from '../src/jobs/novedades.ts';
import { aplicarCalendario, cargarCalendario, type ResultadoCalendario } from '../src/jobs/calendario.ts';
import { evaluarNovedad, proponerArticuloNuevo } from '../src/llm/novedad.ts';
import { ENFRIAMIENTO_DIAS, MINIMO_MADURACION_DIAS } from '../src/editorial/estrategia.ts';
import { decidirEstrategia } from '../src/editorial/estrategia.ts';
import { elegirDueno, explicarDueno } from '../src/editorial/dueno.ts';
import { verificarPaginaPublicada, verificarPostflight, type VerificacionPagina } from '../src/drafts/postflight.ts';
import { llmConfigFromEnv, type LlmConfig, type LlmResponse } from '../src/llm/client.ts';
import { generateBrief, type Brief } from '../src/llm/brief.ts';
import { buildUserPrompt, generateDraft, repararSecciones, type DraftResult } from '../src/drafts/generate.ts';
import { renderDraft, type DraftContent } from '../src/drafts/render.ts';
import { DEFAULT_RULES } from '../src/drafts/seo.ts';
import { loadTools, pickTool, writeToolAlert } from '../src/drafts/tools.ts';
import {
  classifyFunnel, currentMix, mixDeficit, applyMixPriority, type Funnel, type MixBucket,
} from '../src/drafts/funnel.ts';
import { loadCatalog, researchOfficial } from '../src/jobs/research.ts';
import { postText } from '../src/connectors/gchat.ts';
import { writeInfographicHtml, renderInfographic } from '../src/jobs/infographic.ts';
import { writePortadaHtml, renderPortada } from '../src/jobs/portada.ts';
import { generarFotoPortada } from '../src/jobs/portada-foto.ts';
import { revisarHtml } from '../src/drafts/integridad.ts';
import { subirMedia, guardarMetaSeo, asegurarEtiquetas, actualizarEntrada } from '../src/drafts/publicar.ts';
import { escribirPublicacion } from '../src/pipeline/publicacion.ts';
import { accionSobreExistente, buscarEntradaPorSlug, esFichaDeGlosario, publicarEntrada } from '../src/drafts/wp-draft.ts';
import { guardarBrief, guardarCache, leerBriefReutilizable, leerCacheFresca, rutaBriefCache } from '../src/jobs/cache.ts';
import { fetchLivePost, backupDir, saveBackup } from '../src/drafts/intervene.ts';
import {
  loadState, saveState, createJob, touch, isCompleted, jobId, MAX_INTENTOS, summary,
  type Job, type State,
} from '../src/jobs/store.ts';
import { checkCoverage, decideFromCoverage, esEntradaDeGlosario, overlapRatio, type InventoryItem } from '../src/jobs/coverage.ts';
import type { ScoredAlert } from '../src/pipeline/alertas.ts';

loadEnv();

const args = process.argv.slice(2);
const get = (k: string, d?: string): string | undefined => {
  const hit = args.find((a) => a.startsWith(`--${k}=`));
  return hit ? hit.split('=').slice(1).join('=') : d;
};
const flag = (k: string): boolean => args.includes(`--${k}`);

const marketId = get('market', 'mx')!;
const maxConsultas = Number(get('max', '6'));
const forzar = get('forzar');
// Nombre del país para la portada: el mercado no lo guarda porque la
// configuración usa el código ISO, pero la imagen sí lo muestra.
const NOMBRE_PAIS: Record<string, string> = {
  mx: 'México', pa: 'Panamá', ve: 'Venezuela',
  co: 'Colombia', cr: 'Costa Rica', do: 'República Dominicana', es: 'España',
};

// Categorías reales de cada subsitio: sin esto todo cae en «Artículos», la
// genérica, y el contenido deja de agruparse por tema.
const CATEGORIAS: Record<string, Array<{ id: number; match: RegExp }>> = {
  pa: [
    { id: 19, match: /impuest|fiscal|dgi|renta|iva|factur|cufe|tribut/i },
    { id: 15, match: /contab|libro|balance|estado de resultado/i },
    { id: 369, match: /administr|finanz|flujo de caja/i },
    { id: 29, match: /equipo|liderazgo|nomina|salario/i },
  ],
  ve: [
    { id: 8280, match: /impuest|seniat|iva|islr|igtf|tribut|renta/i },
    { id: 2920, match: /contab|libro|balance/i },
    { id: 8281, match: /laboral|nomina|trabajador|salario/i },
    { id: 7896, match: /administr|finanz|flujo de caja/i },
  ],
};

function categoriaPara(marketId: string, tema: string): number[] {
  const hit = (CATEGORIAS[marketId] ?? []).find((c) => c.match.test(tema));
  return hit ? [hit.id] : [];
}

const offline = flag('offline');

/**
 * Modo sin coste: usa un fixture guardado en vez de llamar a Ahrefs, Search Console o al
 * modelo. Sirve para probar la cadena completa sin gastar unidades ni tokens.
 */
type CicloFixture = {
  capturadoEn: string;
  inventory: Array<{ url: string; slug: string; title: string }>;
  gscRows: Array<{ query: string; country: string; clicks: number; impressions: number; ctr: number; position: number }>;
  serp: Record<string, string[]>;
  volume: Record<string, number>;
  official: Array<Record<string, unknown>>;
  briefMarkdown: string;
  draftContent: Record<string, unknown>;
};

let fx: CicloFixture | null = null;
if (offline) {
  const ruta = join(ROOT, 'test', 'fixtures', 'ciclo', `${marketId}.json`);
  if (!existsSync(ruta)) {
    console.error(`BLOQUEO: falta el fixture ${ruta}. Genera uno con scripts/capturar-fixtures-ciclo.ts`);
    process.exit(1);
  }
  fx = JSON.parse(readFileSync(ruta, 'utf8')) as CicloFixture;
}

const STATE_PATH = join(ROOT, get('estado') ?? 'data/estado/ciclo.json');
// Search Console se descarga una vez al día y se reutiliza: el carril `ambos`
// corre la detección en dos procesos y el informe no cambia entre ellos.
process.env.EDITORIAL_GSC_CACHE ??= join(ROOT, 'data', 'cache', 'gsc');
// Registro de gasto: una línea por llamada al modelo, con su fase. Responde
// «¿en qué se fue el dinero?» sin abrir la factura del gateway.
process.env.EDITORIAL_GASTO_LOG ??= join(ROOT, 'data', 'estado', 'gasto.log');

if (flag('limpiar') && existsSync(STATE_PATH)) rmSync(STATE_PATH);

// El estado se carga antes de priorizar: la mezcla editorial 40/40/20 se calcula
// sobre lo ya producido en este mercado.
const state: State = loadState(STATE_PATH);

// Latido: deja constancia de cada corrida (cuándo, quién la lanzó, cómo acabó).
// El cron de Coolify no avisa cuando falla y un mes en silencio se confunde con
// «no había nada que hacer».
const ARCHIVO_LATIDO = join(ROOT, 'data', 'estado', 'corridas', `${marketId}.json`);
const HISTORIAL_CORRIDAS = join(ROOT, 'data', 'estado', 'corridas.log');
const DISPARADOR = disparadorDe(Boolean(process.stdout.isTTY));
let pasoActual = 'inicio';
registrarInicio(ARCHIVO_LATIDO, { market: marketId, disparador: DISPARADOR });
process.on('exit', (codigo) => {
  try {
    // El último paso conocido es lo que dice dónde se quedó la corrida; el job
    // lo lleva actualizado en cada `touch`.
    const paso = pasoActual !== 'inicio' ? pasoActual : (job?.step ?? 'inicio');
    registrarFin(ARCHIVO_LATIDO, HISTORIAL_CORRIDAS, codigo === 0 ? 'ok' : 'fallido', paso);
  } catch {
    /* el latido nunca tumba una corrida */
  }
});

const { markets } = loadMarkets('config/markets');
const market = getMarket(markets, marketId);
// En modo offline no se llama a nadie: no se exige la clave del gateway.
const cfgLlm: LlmConfig = offline
  ? { baseUrl: 'offline://fixture', apiKey: 'no-usada-en-offline', alias: 'fixture' }
  : llmConfigFromEnv();
// El artículo (la llamada cara) puede ir con otro alias: uno que razone menos.
// El brief, que es corto y decide el enfoque, se queda con el modelo bueno.
const cfgArticulo: LlmConfig = {
  ...cfgLlm,
  alias: process.env.EDITORIAL_MODEL_ALIAS_ARTICULO ?? cfgLlm.alias,
};

const log = (m: string): void => console.log(m);

// ── CARRILES ────────────────────────────────────────────────────────────────
// Dos trabajos distintos —optimizar URLs vivas y crear artículos— competían por
// un solo turno al día: el que ganaba se comía el día entero. Ahora cada uno
// tiene su carril. Con `ambos` (defecto) el carril de creación corre primero en
// su propio proceso y este sigue como optimizador: así un fallo de creación no
// tumba la intervención y el estado (colas, enfriamiento, canibalización) sigue
// siendo uno solo. El volumen de Ahrefs se comparte por caché, así que el segundo
// carril casi no cuesta unidades.
const CARRIL_CRUDO = (
  args.find((a) => a.startsWith('--lane='))?.split('=')[1] ??
  process.env.EDITORIAL_LANE ??
  'ambos'
).toLowerCase();
const CARRIL = ['creador', 'creator'].includes(CARRIL_CRUDO)
  ? 'creador'
  : ['optimizador', 'optimizer'].includes(CARRIL_CRUDO)
    ? 'optimizador'
    : 'ambos';
const ES_HIJO = process.env.EDITORIAL_LANE_CHILD === '1';
// En `ambos`, este proceso termina siendo el optimizador.
const CARRIL_EFECTIVO = CARRIL === 'creador' ? 'creador' : 'optimizador';
const soloOptimizar = CARRIL_EFECTIVO === 'optimizador';
const soloCrear = CARRIL_EFECTIVO === 'creador';

if (CARRIL === 'ambos' && !ES_HIJO && !flag('plan')) {
  log('carril: ambos → primero creación (proceso aparte), después optimización');
  const argsHijo = args.filter((a) => !a.startsWith('--lane='));
  const r = spawnSync(process.execPath, [process.argv[1] ?? 'scripts/ciclo.ts', ...argsHijo, '--lane=creador'], {
    stdio: 'inherit',
    env: { ...process.env, EDITORIAL_LANE_CHILD: '1' },
  });
  log(`carril creación: ${r.status === 0 ? 'terminado' : `salió con código ${r.status ?? 'sin estado'}`}`);
}
if (CARRIL !== 'ambos') log(`carril: ${CARRIL_EFECTIVO}`);

log(`disparador: ${DISPARADOR}${DISPARADOR === 'cron' ? ' (sin terminal: Scheduled Task)' : ' (terminal interactiva)'}`);

// Aviso al chat. Nunca puede tumbar una corrida: si el webhook falla, se
// registra en consola y el trabajo sigue su curso.
const WEBHOOK = process.env.GCHAT_WEBHOOK_URL ?? '';
// Todo aviso queda escrito antes de enviarse: si el webhook falla o el mensaje
// se pierde en el chat, queda el registro de qué dijo el agente y cuándo.
const ARCHIVO_AVISOS = join(ROOT, 'data', 'estado', 'avisos.log');
async function avisar(texto: string): Promise<void> {
  try {
    mkdirSync(join(ROOT, 'data', 'estado'), { recursive: true });
    appendFileSync(ARCHIVO_AVISOS, `${new Date().toISOString()} · ${marketId.toUpperCase()}
${texto}

`, 'utf8');
  } catch {
    /* el registro nunca tumba un aviso */
  }
  if (!WEBHOOK || offline) return;
  try {
    await postText(WEBHOOK, texto);
    log('aviso enviado al chat');
  } catch (err) {
    log(`no se pudo avisar al chat: ${(err as Error).message}`);
  }
}


const sep = (t: string): void => console.log(`\n─ ${t} ${'─'.repeat(Math.max(0, 66 - t.length))}`);

log(`CICLO · ${market.countryCode} · ${new Date().toISOString()}`);
log(`modelo: ${cfgLlm.alias} · escrituras en WordPress: ${offline ? 'desactivadas (offline)' : 'activas'} · autopublicación hasta ${(process.env.EDITORIAL_AUTOPUBLICAR_HASTA ?? 'NUNCA').toUpperCase()}`);
if (offline) log(`modo OFFLINE: sin Ahrefs, sin Search Console y sin modelo · fixture del ${fx!.capturadoEn.slice(0, 10)}`);

// ── 1. DETECCIÓN ────────────────────────────────────────────────────────────
sep('1. Detección');

const wpCfg = wpConfigFor(market);
// En modo offline el inventario viene del fixture: no se exigen credenciales.
if (!wpCfg && !offline) {
  console.error('BLOQUEO: sin credenciales de WordPress no hay inventario; no se puede comprobar cobertura.');
  process.exit(1);
}

const inv = offline
  ? { total: fx!.inventory.length, articles: fx!.inventory as never, authMode: 'fixture' as const }
  : await fetchInventory(wpCfg!, { types: market.wpPostTypes, perPage: 100, maxPages: 10 });
// El glosario no entra en el inventario de cobertura: define términos, no
// resuelve consultas. Si un tema solo tiene ficha de glosario, sigue siendo hueco.
type EntradaInv = { type?: string; url: string; slug: string; modified?: string; date?: string };
const soloArticulos = (inv.articles as EntradaInv[]).filter((a) => !esEntradaDeGlosario(a.type));
const inventario: InventoryItem[] = soloArticulos.map((a) => ({
  url: a.url,
  slug: a.slug,
  title: a.slug.replace(/-/g, ' '),
  ...(a.type ? { type: a.type } : {}),
  ...(a.modified ? { modified: a.modified } : {}),
  ...(a.date ? { date: a.date } : {}),
}));
log(
  `inventario: ${inv.total} entradas · ${inv.total - soloArticulos.length} de glosario (no cuentan como cobertura) · ${soloArticulos.length} artículos`,
);

const now = new Date();
const window = windowEndingAt(reportingCutoff(now, 3), 28);
const ISO3: Record<string, string> = { MX: 'MEX', CO: 'COL', PA: 'PAN', CR: 'CRI', DO: 'DOM', VE: 'VEN' };
const pais = ISO3[market.countryCode] ?? market.countryCode;

/**
 * Los tres mercados leen la misma propiedad (`sc-domain:alegra.com`), así que sin
 * filtrar por país cada mercado ve la demanda de los otros: Panamá y Venezuela
 * recibían «consultar rfc» con las mismas 755 impresiones que México y las dos
 * intentaban escribir un artículo sobre un impuesto que no existe allí.
 */
const PAIS_GSC: Record<string, string> = { mx: 'mex', pa: 'pan', ve: 'ven' };
const gsc = offline
  ? { rows: fx!.gscRows as never[] }
  : await (async () => {
      const { token } = await getGscAccessToken(now);
      const crudo = await querySearchAnalytics({
        accessToken: token, siteUrl: market.gscProperty, window,
        dimensions: ['query', 'country'], rowLimit: 5000, maxRows: 5000,
      });
      const pais = PAIS_GSC[marketId];
      if (!pais) return crudo;
      const filas = (crudo.rows ?? []).filter((r) => {
        const c = String((r as { country?: string }).country ?? pais).toLowerCase();
        return c === pais;
      });
      return { ...crudo, rows: filas };
    })();

// position es la posición media de la consulta en el mercado: sin ella no se
// puede decidir si una URL ya rinde lo esperado para su puesto.
type C = { query: string; impressions: number; clicks: number; ctr: number; position: number };

// Temas propuestos a mano (--tema="...") para producir contenido NUEVO: no
// vienen de Search Console porque todavía no existe una página que los rankee.
// Su demanda se comprueba después con Ahrefs y su cobertura con el inventario.
// Además de la línea de comandos, se leen de una cola en disco
// (`config/temas/<mercado>.json` versionada, y `data/entrada/temas/<mercado>.json`
// de runtime): el cron no puede llevar flags, así que sin la cola un tema pedido a
// mano solo se producía en la corrida manual.
const COLA_TEMAS = join(ROOT, 'data', 'entrada', 'temas', `${marketId}.json`);
const COLA_TEMAS_CONFIG = join(ROOT, 'config', 'temas', `${marketId}.json`);
/** Temas ya intentados y descartados, con fecha. Evita proponerlos cada día. */
const TEMAS_DESCARTADOS = join(ROOT, 'data', 'entrada', 'temas', `${marketId}.descartados.json`);
const leerLista = (ruta: string): string[] => {
  try {
    const j = JSON.parse(readFileSync(ruta, 'utf8')) as unknown;
    return Array.isArray(j) ? j.filter((t): t is string => typeof t === 'string' && t.trim().length > 2) : [];
  } catch {
    return [];
  }
};
const leerColaTemas = (): string[] => {
  const vistos = new Set<string>();
  return [...leerLista(COLA_TEMAS_CONFIG), ...leerLista(COLA_TEMAS)].filter((t) => {
      const k = t.trim().toLowerCase();
      if (vistos.has(k)) return false;
      vistos.add(k);
      // Un tema que ya se intentó y se descartó no vuelve cada mañana. Caso real:
      // «libro mayor» en Venezuela se propuso cinco días seguidos porque la URL ya
      // existía y la corrida se cortaba antes de crear un job.
      if (temaDescartado(k)) return false;
      return true;
    });
  };
  /** Temas descartados con fecha: no se reintentan en 90 días. */
  const temaDescartado = (consulta: string): boolean => {
    try {
      if (!existsSync(TEMAS_DESCARTADOS)) return false;
      const mapa = JSON.parse(readFileSync(TEMAS_DESCARTADOS, 'utf8')) as Record<string, string>;
      const cuando = mapa[consulta.trim().toLowerCase()];
      if (!cuando) return false;
      const vigencia = 90 * 86_400_000;
      return Date.now() - new Date(cuando).getTime() < vigencia;
    } catch {
      return false;
    }
  };
  /**
   * Un tema se descarta cuando NO CONVIENE, no cuando el agente no pudo.
   *
   * Antes todo bloqueo mandaba el tema 90 días a la nevera: un fallo de puertas o
   * una URL ocupada enterraban un tema con demanda durante un trimestre.
   *   dias = 90  el tema no conviene (lo atiende otra URL, ya se descartó antes)
   *   dias = 7   bloqueo técnico: mañana se vuelve a intentar
   */
  const marcarTemaDescartado = (consulta: string, motivo: string, dias = 90): void => {
    try {
      mkdirSync(join(ROOT, 'data', 'entrada', 'temas'), { recursive: true });
      const mapa = existsSync(TEMAS_DESCARTADOS)
        ? (JSON.parse(readFileSync(TEMAS_DESCARTADOS, 'utf8')) as Record<string, string>)
        : {};
      mapa[consulta.trim().toLowerCase()] = new Date().toISOString();
      writeFileSync(TEMAS_DESCARTADOS, JSON.stringify(mapa, null, 1), 'utf8');
      log(`  tema descartado ${dias} días: «${consulta}» — ${motivo}`);
    } catch {
      /* si no se puede escribir, se reintenta mañana */
    }
  };
const quitarDeColaTemas = (consumido: string): void => {
  // Solo se toca la cola de runtime: la de config se resuelve por `consultaResuelta`.
  const cola = leerLista(COLA_TEMAS);
  const resto = cola.filter((t) => t.trim().toLowerCase() !== consumido.trim().toLowerCase());
  if (resto.length === cola.length) return;
  try {
    writeFileSync(COLA_TEMAS, JSON.stringify(resto, null, 1), 'utf8');
    log(`  tema consumido de la cola: «${consumido}» (quedan ${resto.length})`);
  } catch {
    /* si no se puede escribir, el job ya existe y no se duplica */
  }
};

const temasNuevos = [
  ...process.argv.slice(2)
    .filter((a) => a.startsWith('--tema='))
    .map((a) => a.slice('--tema='.length).trim())
    .filter((t) => t.length > 2),
  ...leerColaTemas(),
];

// Una consulta ya resuelta no vuelve a entrar, y se descarta ANTES de cortar la
// lista. Antes se cortaba primero: en un mercado maduro las 6 de mas
// impresiones ya estaban hechas y la corrida terminaba «sin oportunidad
// accionable» aunque hubiera cientos de consultas detras (MX, 6-nov).
const consultaResuelta = (q: string): boolean =>
  [jobId(marketId, 'intervencion', q), jobId(marketId, 'nuevo', q)].some((id) => {
    const j = state.jobs[id];
    return Boolean(j && (isCompleted(j.status) || (j.status === 'fallido' && j.attempts >= MAX_INTENTOS)));
  });

const desdeGscTodas: C[] = (gsc.rows ?? [])
  .filter((r) => (!r.country || r.country === pais) && typeof r.query === 'string' && r.query !== '')
  .map((r) => ({ query: r.query as string, impressions: r.impressions, clicks: r.clicks, ctr: r.ctr ?? 0, position: r.position ?? 0 }))
  .filter((r) => r.impressions >= 500 && !/alegra/i.test(r.query))
  .sort((a, b) => b.impressions - a.impressions);

const yaTrabajadas = desdeGscTodas.filter((r) => consultaResuelta(r.query)).length;
const desdeGsc = desdeGscTodas.filter((r) => !consultaResuelta(r.query)).slice(0, maxConsultas);

const yaEnGsc = new Set(desdeGsc.map((c) => c.query.toLowerCase()));
const candidatas: C[] = [
  ...temasNuevos
    .filter((t) => !yaEnGsc.has(t.toLowerCase()))
    .map((query) => ({ query, impressions: 0, clicks: 0, ctr: 0, position: 0 })),
  ...desdeGsc,
];

if (temasNuevos.length > 0) log(`temas nuevos propuestos: ${temasNuevos.length}`);

log(
  `candidatas evaluadas: ${candidatas.length} · ${desdeGscTodas.length} consultas con 500+ impresiones · ${yaTrabajadas} ya trabajadas` +
    ` (de ${gsc.rows?.length ?? 0} filas consulta×país)`,
);

// ── Página+consulta ANTES de priorizar ─────────────────────────────────────
/**
 * La prioridad se medía con las impresiones de la CONSULTA en el mercado.
 * «certifica» puntuaba 19.308 y la URL que se iba a intervenir tenía 23: esas
 * búsquedas las atendían otras páginas. Aquí se baja la tabla página+consulta
 * una sola vez y la prioridad pasa a medirse con lo que la URL recibe.
 */
const claveDeUrl = (u: string): string =>
  u.replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '').toLowerCase();

const paginaActual: { rows: GscRow[] } = offline
  ? { rows: [] }
  : await (async () => {
      const { token } = await getGscAccessToken(now);
      return querySearchAnalytics({
        accessToken: token, siteUrl: market.gscProperty, window,
        dimensions: ['page', 'query'], pageContains: market.basePath || '/',
        rowLimit: 25000, maxRows: 25000,
      });
    })();
const paginaPrevia: { rows: GscRow[] } = offline
  ? { rows: [] }
  : await (async () => {
      const { token } = await getGscAccessToken(now);
      const anterior = windowEndingAt(reportingCutoff(new Date(window.start), 1), 28);
      return querySearchAnalytics({
        accessToken: token, siteUrl: market.gscProperty, window: anterior,
        dimensions: ['page', 'query'], pageContains: market.basePath || '/',
        rowLimit: 25000, maxRows: 25000,
      });
    })();

/** Impresiones que esa URL recibe por esa consulta. null = la URL no aparece. */
const impresionesDeLaUrl = (url: string, consulta: string): number | null => {
  const objetivo = claveDeUrl(url);
  const q = consulta.toLowerCase();
  let total = 0;
  let visto = false;
  for (const r of paginaActual.rows) {
    if (claveDeUrl(String(r.page ?? '')) !== objetivo) continue;
    visto = true;
    if (String(r.query ?? '').toLowerCase() === q) total += Number(r.impressions ?? 0);
  }
  return visto ? total : null;
};


// ── 2. PRIORIZACIÓN con cobertura ───────────────────────────────────────────
sep('2. Priorización con evidencia');

type Oportunidad = {
  c: C; veredicto: string; decision: string; motivo: string;
  volumen: number | null; serpRank: number | null; prioridad: number; best: string | null;
  funnel: Funnel; mixedTool: boolean;
};

// Herramientas del mercado: se cargan antes de priorizar porque determinan si
// la oportunidad puede sostener un lead magnet (la casilla del 20 %).
const catalogo = loadTools(join(ROOT, 'config', 'tools'), marketId);

const oportunidades: Oportunidad[] = [];

// Volumen: UNA sola llamada para TODAS las consultas que falten. Ahrefs cobra
// por fila devuelta (~42 unidades), así que lo caro no es la petición sino volver
// a pedir una keyword ya conocida.
const volumenes = new Map<string, number | null>();
// Caché POR KEYWORD, no por conjunto: antes la clave era el hash de la lista de
// candidatas y, como la lista cambia todos los días, la caché casi nunca servía y
// se pagaban las 6 filas otra vez. El volumen se mueve una vez al mes: 30 días.
const CACHE_VOLUMEN = join(ROOT, 'data', 'cache', 'volumen', marketId);
const TTL_VOLUMEN = 30 * 24 * 60 * 60 * 1000;
const archivoVolumen = (keyword: string): string =>
  join(CACHE_VOLUMEN, `${createHash('sha1').update(keyword.trim().toLowerCase()).digest('hex').slice(0, 16)}.json`);

const volumenGuardado = (keyword: string): AhrefsKeyword | null => {
  try {
    const j = JSON.parse(readFileSync(archivoVolumen(keyword), 'utf8')) as { at: number; row: AhrefsKeyword };
    if (!j.row || typeof j.at !== 'number' || Date.now() - j.at > TTL_VOLUMEN) return null;
    return j.row;
  } catch {
    return null;
  }
};

const guardarVolumen = (row: AhrefsKeyword): void => {
  try {
    mkdirSync(CACHE_VOLUMEN, { recursive: true });
    writeFileSync(archivoVolumen(row.keyword), JSON.stringify({ at: Date.now(), row }), 'utf8');
  } catch {
    /* sin caché se sigue: solo cuesta unidades la próxima vez */
  }
};
// Presupuesto de Ahrefs: la API REST no devuelve el coste real, así que se
// estima (filas × 42) y se corta al llegar al tope del día o del mes.
// El contador es POR MERCADO: con uno global, el tercer mercado del día se
// quedaba sin presupuesto para la demanda (3 mercados × 1.092 unidades > 3.000).
const AHREFS_ESTADO = join(ROOT, 'data', 'estado', 'ahrefs', `${marketId}.json`);
const topeAhrefs = topeDesdeEntorno();
let ahrefsEstado: EstadoAhrefs = leerEstado(AHREFS_ESTADO, now);
// Consumo de ESTA corrida (el estado guarda el del día): el aviso no debe decir
// «3 llamadas» cuando el ciclo hizo cero y las otras dos fueron de una prueba.
let ahrefsCorrida = { llamadas: 0, filas: 0, unidades: 0 };
const anotarAhrefs = (filas: number): void => {
  ahrefsCorrida = {
    llamadas: ahrefsCorrida.llamadas + 1,
    filas: ahrefsCorrida.filas + filas,
    unidades: ahrefsCorrida.unidades + estimarUnidades(filas),
  };
};

if (offline) {
  for (const c of candidatas) volumenes.set(c.query, fx!.volume[c.query] ?? null);
} else {
  // Solo Ahrefs: una llamada con lo que no esté en caché. Da volumen, dificultad,
  // potencial de tráfico e intenciones. Si no responde, se decide sin volumen y
  // el log lo dice: nunca se inventa una cifra.
  const claves = candidatas.map((c) => c.query);
  const faltantes: string[] = [];
  let deCache = 0;
  for (const k of claves) {
    const row = volumenGuardado(k);
    if (row) {
      volumenes.set(k.toLowerCase(), row.volume);
      deCache += 1;
    } else {
      faltantes.push(k);
    }
  }

  if (faltantes.length === 0) {
    log(`  volumen: caché · ${deCache} consulta(s) · 0 unidades`);
  } else {
    const permiso = puedeGastar(ahrefsEstado, faltantes.length, now, topeAhrefs);
    if (!permiso.permitido) {
      ahrefsEstado = cortar(ahrefsEstado, `volumen: ${permiso.motivo}`, now);
      log(`  AVISO: Ahrefs cortado por presupuesto (${permiso.motivo}) → se prioriza sin volumen`);
    } else {
      const ah = await keywordOverview(faltantes, marketId);
      if (ah.ok) {
        for (const r of ah.rows) {
          volumenes.set(r.keyword.toLowerCase(), r.volume);
          guardarVolumen(r);
        }
        ahrefsEstado = registrar(ahrefsEstado, ah.rows.length || faltantes.length, now);
        anotarAhrefs(ah.rows.length || faltantes.length);
        guardarEstado(AHREFS_ESTADO, ahrefsEstado);
        log(`  volumen: Ahrefs · ${ah.rows.length} nueva(s)${deCache > 0 ? ` + ${deCache} de caché` : ''} · 0 filas repetidas`);
      } else {
        log(`  AVISO: Ahrefs no respondió (${ah.error ?? 'sin detalle'}) → se prioriza sin volumen`);
      }
    }
  }
}

// SERP: se pide solo cuando hace falta. Si el inventario del blog ya responde a
// la consulta con solapamiento alto, el SERP no cambia la decisión y se ahorra.
// Se guarda 7 días: la posición la manda Search Console, el SERP aquí solo sirve
// para saber contra quién se compite (y eso no cambia de un día a otro).
const CACHE_SERP = join(ROOT, 'data', 'cache', 'serp');
mkdirSync(CACHE_SERP, { recursive: true });
const TTL_SERP = Number(process.env.AHREFS_SERP_TTL_HORAS ?? 168) * 60 * 60 * 1000;

const serpDe = async (query: string): Promise<{ items: Array<{ url: string; position: number }>; origen: string }> => {
  if (offline) return { items: (fx!.serp[query] ?? []).map((url, i) => ({ url, position: i + 1 })), origen: 'fixture' };

  const archivo = join(CACHE_SERP, `${marketId}-${createHash('sha1').update(query).digest('hex').slice(0, 16)}.json`);
  try {
    const guardado = JSON.parse(readFileSync(archivo, 'utf8')) as { at: number; items: Array<{ url: string; position: number }> };
    if (Date.now() - guardado.at < TTL_SERP) return { items: guardado.items, origen: 'caché' };
  } catch { /* sin caché previa */ }

  const ah = await (async () => {
    const permiso = puedeGastar(ahrefsEstado, 10, now, topeAhrefs);
    if (!permiso.permitido) {
      ahrefsEstado = cortar(ahrefsEstado, `serp «${query}»: ${permiso.motivo}`, now);
      guardarEstado(AHREFS_ESTADO, ahrefsEstado);
      log(`  AVISO: SERP de «${query}» omitido por presupuesto (${permiso.motivo})`);
      return { ok: false as const, rows: [] as SerpItem[], units: 0, error: permiso.motivo };
    }
    return serpTop(query, marketId);
  })();
  if (ah.ok && ah.rows.length > 0) {
    writeFileSync(archivo, JSON.stringify({ at: Date.now(), items: ah.rows }));
    ahrefsEstado = registrar(ahrefsEstado, ah.rows.length, now);
    anotarAhrefs(ah.rows.length);
    guardarEstado(AHREFS_ESTADO, ahrefsEstado);
    return { items: ah.rows, origen: 'Ahrefs' };
  }
  // Sin SERP no se inventa posición: el inventario y Search Console siguen dando
  // la evidencia que hace falta para decidir.
  return { items: [], origen: 'sin SERP' };
};

// ¿Basta el inventario para decidir, sin pedir el SERP?
const inventarioResponde = (query: string, umbral = 0.75): boolean =>
  inventario.some((i) => overlapRatio(query, i.title) >= umbral || overlapRatio(query, i.slug.replace(/-/g, ' ')) >= umbral);

let serpsPagados = 0;
// Lectura del SERP por consulta: si el resultado de arriba es navegacional o de
// un dominio enorme, mejorar el título no recupera el clic.
const lecturasSerp = new Map<string, string>();
for (const c of candidatas) {
  const sinSerp = { items: [] as Array<{ url: string; position: number }>, origen: 'sin SERP' };
  const serp = inventarioResponde(c.query) ? sinSerp : await serpDe(c.query);
  if (serp.origen === 'Ahrefs') serpsPagados += 1;
  const lectura = lecturaDelSerp(serp.items as SerpItem[]);
  if (lectura) lecturasSerp.set(c.query, lectura);
  const volumen = volumenes.get(c.query.toLowerCase()) ?? null;

  const cov = checkCoverage({
    query: c.query, marketHost: market.host, marketPath: market.basePath,
    inventory: inventario, serpItems: serp.items.map((i) => ({ url: i.url, rank: i.position })),
  });
  const d = decideFromCoverage(cov, { volume: volumen, minVolume: 500 });
  if (d.decision === 'INTERVENIR' && cov.best?.url && impresionesDeLaUrl(cov.best.url, c.query) === null) {
    log(`  · «${c.query}»: ${cov.best.url.replace('https://blog.alegra.com', '')} no está en la tabla página+consulta (corte de 25.000 filas): no se le atribuyen las ${c.impressions} impresiones de la consulta`);
  }
  const { funnel } = classifyFunnel(c.query);
  const mixedTool = pickTool(catalogo, [c.query]) !== null;

  oportunidades.push({
    c, veredicto: cov.verdict, decision: d.decision, motivo: d.reason,
    volumen, serpRank: cov.best?.serpRank ?? null,
    // Impresiones que la URL recibe por esta consulta, no las de la consulta en el
    // mercado. Si la URL no aparece en la tabla, no se le atribuye el tráfico de
    // otras páginas: cuenta como cero y se dice en el log.
    prioridad:
      d.decision === 'CREAR_CON_ACTIVO'
        ? (volumen ?? 0)
        : d.decision === 'INTERVENIR'
          ? (cov.best?.url ? (impresionesDeLaUrl(cov.best.url, c.query) ?? 0) : 0)
          : 0,
    best: cov.best?.url ?? null,
    funnel, mixedTool,
  });
}

if (!offline) {
  log(`  consultas de pago: volumen en 1 llamada + ${serpsPagados} de SERP (de ${candidatas.length} candidatas)`);
}
if (ahrefsCorrida.llamadas > 0) {
  log(`  esta corrida: ${ahrefsCorrida.llamadas} llamada(s) · ${ahrefsCorrida.filas} fila(s) · ≈${ahrefsCorrida.unidades.toLocaleString('es-MX')} unidades`);
}
log(`  ${resumenConsumo(ahrefsEstado, now, topeAhrefs)}`);
for (const [consulta, lectura] of lecturasSerp) log(`  SERP «${consulta}»: ${lectura}`);
if (ahrefsEstado.cortes.length > 0) {
  const ultimo = ahrefsEstado.cortes.at(-1)!;
  log(`  último corte de presupuesto: ${ultimo.motivo}`);
}

// Mezcla editorial 40/40/20 sobre lo ya producido para este mercado.
const producidas = Object.values(state.jobs)
  .filter((j) => j.marketId === marketId && j.status === 'hecho')
  .map((j) => (j.result?.bucket as MixBucket | undefined) ?? 'tofu');
const mix = currentMix(producidas);
const deficit = mixDeficit(mix);

const totalProducidas = producidas.length;
log(
  totalProducidas === 0
    ? 'mezcla actual: sin historial en este mercado (sin ajuste)'
    : `mezcla actual: tofu ${Math.round(mix.tofu.share * 100)}% · mofu ${Math.round(mix.mofu.share * 100)}% · lead magnet ${Math.round(mix.leadmagnet.share * 100)}%` +
      (deficit.length > 0 ? ` · falta ${deficit[0]!.bucket}` : ' · equilibrada'),
);

const conMezcla = applyMixPriority(oportunidades, deficit);

// Una oportunidad ya trabajada no compite: si se quedara en el ranking ganaría
// siempre la primera y la corrida terminaría sin producir nada. Se aparta y
// manda la siguiente.
const yaHechas = new Set(
  Object.values(state.jobs).filter((j) => isCompleted(j.status)).map((j) => j.id),
);
// Un trabajo que ya falló todas sus oportunidades no puede volver a ganar el
// ranking: si no se aparta, cada corrida choca con él y el mercado entero se
// queda sin trabajar (MX, 6-nov: tres fallos y los demás temas sin mirar).
const agotadas = new Set(
  Object.values(state.jobs).filter((j) => j.status === 'fallido' && j.attempts >= MAX_INTENTOS).map((j) => j.id),
);
const idDe = (o: { decision: string; c: { query: string } }) =>
  jobId(marketId, o.decision === 'INTERVENIR' ? 'intervencion' : 'nuevo', o.c.query);

// Una URL intervenida no se vuelve a tocar en 15 días: hay que dejar que Google
// reevalúe el cambio. Sin esta espera, cada corrida reescribía la misma entrada
// y el rendimiento no se podía medir.
// El valor vive en `src/editorial/estrategia.ts` (ENFRIAMIENTO_DIAS) para que el
// selector, el Pareto y el diagnóstico usen el MISMO número. Aquí solo se lee.
const ultimaIntervencion = new Map<string, string>();
// La clave se normaliza UNA vez aquí: `normalizarUrl` quita barra final y
// mayúsculas. Antes el mapa guardaba `.../slug/` y el selector preguntaba por
// `.../slug`, así que el enfriamiento de 45 días no se aplicaba a la página
// recién intervenida y el Pareto la seguía ofreciendo como libre.
const claveDePagina = (url: string): string => normalizarUrl(url);
for (const j of Object.values(state.jobs)) {
  if (j.kind !== 'intervencion' || j.status !== 'hecho') continue;
  const r = j.result as { publicacion?: { link?: string }; url?: string } | undefined;
  // La clave es la URL de la entrada, no la consulta: el enfriamiento protege
  // una PÁGINA. Si el job guardó la url del snapshot, esa manda; el enlace de la
  // publicación es el siguiente candidato y la consulta solo el último recurso
  // (cuando la entrada aún no existía).
  const clave = r?.url || r?.publicacion?.link ? claveDePagina((r?.url ?? r?.publicacion?.link)!) : `q:${j.target.toLowerCase()}`;
  const previo = ultimaIntervencion.get(clave);
  if (!previo || j.updatedAt > previo) ultimaIntervencion.set(clave, j.updatedAt);
}

// ── LAS DOS COLAS Y EL TURNO ────────────────────────────────────────────────
/**
 * A · intervenir: páginas con brecha de CTR. La unidad es la URL porque una
 * consulta la atienden varias páginas y solo una recibe el tráfico.
 * B · crear: consultas con demanda y sin dueño dentro del blog.
 *
 * Se arman antes del plan para que `--plan` muestre la misma decisión que la
 * corrida real, y no una lista ordenada de otra manera.
 */
// El Pareto de la cola A se mide con la MISMA ventana que la etapa 1 (90 días).
// Con 28 días, Venezuela elegía una página cuyo CTR a 90 días «rinde lo
// esperado» y la corrida se detenía justo después de elegirla.
const ventana90 = windowEndingAt(reportingCutoff(now, 3), 90);
const pagina90: { rows: GscRow[] } = offline
  ? { rows: [] }
  : await (async () => {
      const { token } = await getGscAccessToken(now);
      return querySearchAnalytics({
        accessToken: token, siteUrl: market.gscProperty, window: ventana90,
        dimensions: ['page', 'query'], pageContains: market.basePath || '/',
        rowLimit: 25000, maxRows: 25000,
      });
    })();
// Los 90 días anteriores: la tendencia y la caída material se miden contra una
// ventana del MISMO tamaño. Con 28 días de referencia, cualquier página parecía
// caer un 66 % solo porque la ventana era más corta.
const paginaPrevia90: { rows: GscRow[] } = offline
  ? { rows: [] }
  : await (async () => {
      const { token } = await getGscAccessToken(now);
      const anterior = windowEndingAt(reportingCutoff(new Date(ventana90.start), 1), 90);
      return querySearchAnalytics({
        accessToken: token, siteUrl: market.gscProperty, window: anterior,
        dimensions: ['page', 'query'], pageContains: market.basePath || '/',
        rowLimit: 25000, maxRows: 25000,
      });
    })();

const paretoConEstado = marcarEstados(
  construirPareto(pagina90.rows as never, { minimoImpresiones: 500, dias: 90, host: market.host }),
  ultimaIntervencion,
  { cooldownDias: ENFRIAMIENTO_DIAS, hoy: now },
);

// Solo las URLs DENTRO del enfriamiento se apartan de la cola. Antes se
// apartaba todo lo intervenido alguna vez y una página no volvía nunca.
const yaIntervenidas = new Set(
  [...ultimaIntervencion.entries()]
    .filter(([, fecha]) => (now.getTime() - new Date(fecha).getTime()) / 86_400_000 < ENFRIAMIENTO_DIAS)
    .map(([u]) => u),
);
// Una página editada hace tres días no entra en la cola: se elegiría, la etapa 1
// la frenaría por falta de señal y la corrida terminaría sin trabajar nada. La
// maduración de 0 a 45 días se aplica aquí, con la fecha del último cambio.
const fechaPorUrl = new Map<string, string>();
for (const i of inventario) {
  const fechas = [i.date, i.modified].filter((f): f is string => Boolean(f)).sort();
  fechaPorUrl.set(normalizarUrl(i.url), fechas.at(-1) ?? '');
}
const estaMadura = (url: string): boolean => {
  const fecha = fechaPorUrl.get(normalizarUrl(url));
  if (!fecha) return true;
  const dias = Math.floor((now.getTime() - new Date(fecha).getTime()) / 86_400_000);
  return !Number.isFinite(dias) || dias >= MINIMO_MADURACION_DIAS;
};
// El candidato se valida con la MISMA función que después lo va a juzgar. Antes
// el potencial se calculaba con el Pareto y el veredicto con otra agregación: en
// Venezuela la cola proponía una página con 54 clics/mes y la etapa 1 la
// declaraba «rinde lo esperado» en la línea siguiente.
const diasDesdeFecha = (url: string): number | null => {
  const fecha = fechaPorUrl.get(normalizarUrl(url));
  if (!fecha) return null;
  const dias = Math.floor((now.getTime() - new Date(fecha).getTime()) / 86_400_000);
  return Number.isFinite(dias) ? dias : null;
};

const colaA = colaDeIntervencion(paretoConEstado, { enEnfriamiento: yaIntervenidas, max: 40 })
  .filter((c) => !c.url || estaMadura(c.url))
  .map((c) => {
    if (!c.url) return { c, veredicto: null };
    const veredicto = decidirEstrategia(
      evidenciaDesdeFilas({
        market: marketId,
        url: c.url,
        filasActuales: pagina90.rows as unknown as Array<Record<string, unknown>>,
        filasPrevias: [],
        diasPublicada: diasDesdeFecha(c.url),
      }),
    );
    return { c, veredicto };
  })
  .filter((x) => x.veredicto?.decision === 'INTERVENIR')
  .sort((a, b) => (b.veredicto?.metricas.potencial ?? 0) - (a.veredicto?.metricas.potencial ?? 0))
  .slice(0, 12)
  .map((x) => ({ ...x.c, prioridad: x.veredicto?.metricas.potencial ?? x.c.prioridad, motivo: x.veredicto?.motivos[0] ?? x.c.motivo }));

// Quién atiende cada consulta dentro del blog: la mayor cantidad de impresiones
// que una sola URL recibe por ella. Si nadie llega al umbral, la demanda está
// libre y cabe una URL nueva.
const maximoDuenio = new Map<string, number>();
for (const r of paginaActual.rows) {
  const q = String(r.query ?? '').toLowerCase();
  if (!q) continue;
  const imp = Number(r.impressions ?? 0);
  if (imp > (maximoDuenio.get(q) ?? 0)) maximoDuenio.set(q, imp);
}

// Cola B: demanda que el BLOG no atiende. Se pregunta a Search Console si alguna
// página del blog rankea por esa consulta, no si el título se parece: comparando
// palabras, «renovar e firma sat» quedaba tapada por el artículo «qué es la
// e.firma», y esa familia (~10.700 impresiones de renovación) la atiende hoy
// ayuda.alegra.com, no el blog.
const coberturaDelBlog = new Map<string, { posicion: number; impresiones: number }>();
for (const r of pagina90.rows) {
  const q = String(r.query ?? '').toLowerCase();
  if (!q) continue;
  const impresiones = Number(r.impressions ?? 0);
  const posicion = Number(r.position ?? 99);
  const previo = coberturaDelBlog.get(q);
  if (!previo || impresiones > previo.impresiones) coberturaDelBlog.set(q, { posicion, impresiones });
}
/** El blog atiende la consulta si alguna de sus páginas la recibe y está en el top 15. */
const loAtiendeElBlog = (query: string): boolean => {
  const c = coberturaDelBlog.get(query.toLowerCase());
  // Basta con que el blog reciba impresiones por esa consulta: la pieza existe
  // aunque esté en el puesto 31 («diot»: 241 impresiones en posición 31). Eso es
  // intervención, no creación. Sin ninguna impresión (renovar la e.firma), el
  // blog no la atiende y ahí cabe artículo nuevo.
  return Boolean(c && c.impresiones >= 20);
};

// Una pieza recién publicada tarda en aparecer en Search Console: «certifica»
// figura con 19.308 impresiones de mercado y su página tiene 23 porque salió
// hace cuatro días. Mientras madura, no se crea la variante.
const palabrasDePiezasRecientes = new Set<string>();
for (const i of inventario) {
  const fecha = [i.date, i.modified].filter((f): f is string => Boolean(f)).sort().at(-1);
  if (!fecha) continue;
  const dias = Math.floor((now.getTime() - new Date(fecha).getTime()) / 86_400_000);
  if (!Number.isFinite(dias) || dias >= MINIMO_MADURACION_DIAS) continue;
  for (const w of String(i.slug ?? '').toLowerCase().split('-')) if (w.length > 4) palabrasDePiezasRecientes.add(w);
}
const compiteConPiezaReciente = (query: string): boolean =>
  query
    .toLowerCase()
    .split(' ')
    .some((w) => w.length > 4 && palabrasDePiezasRecientes.has(w));

// Demanda que el blog no capta pero cuya PIEZA ya existe: eso no es un artículo
// nuevo, es intervenir esa pieza para que atienda también esa consulta. Caso
// real: «renovar e firma sat» (2.437 impresiones) frente a
// /mexico/que-hacer-si-mi-firma-fiel-esta-vencida/.
const sinCaptar = desdeGscTodas
  .filter((c) => c.impressions >= 500)
  .filter((c) => !consultaResuelta(c.query))
  .filter((c) => !loAtiendeElBlog(c.query));

const piezaParaConsulta = (query: string): string | null => {
  const q = query.toLowerCase();
  let mejor: { url: string; ratio: number } | null = null;
  for (const i of inventario) {
    const ratio = Math.max(
      overlapRatio(q, String(i.slug ?? '').replace(/-/g, ' ')),
      overlapRatio(q, String(i.title ?? '')),
    );
    // 0,33 y no 0,5: la pieza no repite las palabras de la consulta. «renovar e
    // firma sat» (3 palabras) solo comparte «firma» con
    // «que-hacer-si-mi-firma-fiel-esta-vencida», y esa pieza es la que debe
    // atenderla. Con 0,5 el sistema la veía como tema nuevo.
    if (ratio >= 0.33 && (!mejor || ratio > mejor.ratio)) mejor = { url: i.url, ratio };
  }
  return mejor?.url ?? null;
};

// Se agrupan por pieza: cinco variantes de la misma consulta no son cinco
// trabajos, son uno con más demanda detrás.
const demandaPorPieza = new Map<string, { impresiones: number; consultas: string[] }>();
for (const c of sinCaptar) {
  const pieza = piezaParaConsulta(c.query);
  if (!pieza) continue;
  const previo = demandaPorPieza.get(pieza) ?? { impresiones: 0, consultas: [] };
  previo.impresiones += c.impressions;
  if (previo.consultas.length < 5) previo.consultas.push(c.query);
  demandaPorPieza.set(pieza, previo);
}

const colaDemandaSinCaptar = [...demandaPorPieza.entries()]
  .map(([url, d]) => {
    const consulta = d.consultas[0] ?? '';
    return {
      tipo: 'INTERVENIR' as const,
      url,
      query: consulta,
      impresiones: d.impresiones,
      clics: 0,
      ctr: 0,
      posicion: 0,
      // La pieza existe pero no recibe esa demanda: se estima el clic perdido
      // con la curva acordada (3 % si compite por el top 3).
      prioridad: Math.round(((d.impresiones / 3) * 0.03)),
      motivo: `la pieza existe pero no capta ${d.impresiones.toLocaleString('es-MX')} impresiones de ${d.consultas.length} consulta(s): «${consulta}»`,
    };
  })
  .sort((a, b) => b.prioridad - a.prioridad)
  .slice(0, 12);

colaA.push(...colaDemandaSinCaptar.filter((c) => !colaA.some((x) => x.url === c.url)));
colaA.sort((a, b) => b.prioridad - a.prioridad);

// URLs que ya pasaron la etapa 1 en esta corrida y están maduras y fuera de
// enfriamiento: son las únicas que pueden sustituir a la consulta ganadora. Así
// el selector y el filtro de gasto no se contradicen en la misma corrida.
const elegiblesEtapa1 = new Set(
  colaA.map((c) => c.url).filter((u): u is string => Boolean(u)).map((u) => normalizarUrl(u)),
);

/**
 * Huecos de demanda con Ahrefs. Solo lo usa el carril de creación: es la demanda
 * que Search Console no puede ver porque no tenemos ni una URL. Una consulta por
 * mercado y semana (caché 7 días), con el mismo presupuesto que el resto.
 */
const CACHE_DEMANDA = join(ROOT, 'data', 'cache', 'demanda');
const TTL_DEMANDA = 7 * 24 * 60 * 60 * 1000;

// Temas que el mercado declara fuera de alcance (Venezuela: nómina y laboral).
// Se aplica a las consultas y a los términos de Ahrefs antes de proponer nada.
const patronExcluido = (market as { temasExcluidos?: { patron?: string } }).temasExcluidos?.patron;
const temaExcluido = (texto: string): boolean => {
  if (!patronExcluido) return false;
  const plano = texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  try {
    return new RegExp(patronExcluido, 'i').test(plano);
  } catch {
    return true; // un patrón roto cierra la puerta, no la abre
  }
};

const huecosConAhrefs = async (): Promise<
  Array<{
    tipo: 'CREAR';
    url: undefined;
    query: string;
    impresiones: number;
    clics: number;
    ctr: number;
    posicion: number;
    prioridad: number;
    motivo: string;
  }>
> => {
  if (offline) return [];
  try {
    // Semillas: las consultas con más impresiones (no las primeras de la lista).
    // Sus «hermanas» son la demanda que no cubrimos; los términos de una sola
    // palabra se descartan porque arrastran ruido («rfc» → RFC de internet).
    const semillas = [...candidatas]
      .sort((a, b) => b.impressions - a.impressions)
      .map((c) => c.query)
      .filter((q) => q.split(/\s+/).length >= 3)
      .filter((q, i, all) => all.indexOf(q) === i)
      .slice(0, 3);
    if (semillas.length === 0) return [];

    const archivo = join(CACHE_DEMANDA, `${marketId}-${createHash('sha1').update(semillas.join('|')).digest('hex').slice(0, 12)}.json`);
    let terminos: TerminoDemanda[] | null = null;
    try {
      const j = JSON.parse(readFileSync(archivo, 'utf8')) as { at: number; terminos: TerminoDemanda[] };
      if (Date.now() - j.at < TTL_DEMANDA) terminos = j.terminos;
    } catch {
      /* sin caché previa */
    }

    if (!terminos) {
      const permiso = puedeGastar(ahrefsEstado, 20, now, topeAhrefs);
      if (!permiso.permitido) {
        ahrefsEstado = cortar(ahrefsEstado, `demanda: ${permiso.motivo}`, now);
        guardarEstado(AHREFS_ESTADO, ahrefsEstado);
        log(`  AVISO: huecos de demanda omitidos por presupuesto (${permiso.motivo})`);
        return [];
      }
      const r = await matchingTerms(semillas, marketId, 20);
      if (!r.ok) {
        log(`  AVISO: Ahrefs no dio términos para la demanda (${r.error ?? 'sin detalle'})`);
        return [];
      }
      terminos = r.rows;
      ahrefsEstado = registrar(ahrefsEstado, r.rows.length || 20, now);
      anotarAhrefs(r.rows.length || 20);
      guardarEstado(AHREFS_ESTADO, ahrefsEstado);
      try {
        mkdirSync(CACHE_DEMANDA, { recursive: true });
        writeFileSync(archivo, JSON.stringify({ at: Date.now(), terminos }), 'utf8');
      } catch {
        /* sin caché se repite la consulta la próxima semana */
      }
    }

    const yaTrabajadas = new Set(
      Object.values(state.jobs)
        .filter((j) => j.marketId === marketId)
        .map((j) => (j.result?.slug as string | undefined) ?? '')
        .filter(Boolean)
        .map((s) => s.replace(/-/g, ' ')),
    );
    const huecos = huecosDeDemanda((terminos ?? []).filter((t) => !temaExcluido(t.keyword)), {
      // Umbral más bajo que el del selector: si una pieza ya trata el tema, el
      // hueco no pide artículo nuevo, pide ampliarla. Con 0.75 se colaban como
      // «sin cubrir» variantes de la constancia que el blog ya tiene.
      cubierta: (q) => inventarioResponde(q, 0.5),
      descartadas: yaTrabajadas,
      max: 4,
    });
    for (const h of huecos) log(`  hueco de demanda: «${h.consulta}» · ${h.motivo}`);
    if (huecos.length === 0) {
      const conVolumen = (terminos ?? []).filter((t) => (t.volume ?? 0) >= 300).length;
      const faciles = (terminos ?? []).filter((t) => (t.volume ?? 0) >= 300 && t.difficulty !== null && t.difficulty <= 45).length;
      log(`  demanda: ${(terminos ?? []).length} término(s) · ${conVolumen} con volumen ≥300 · ${faciles} además fáciles · 0 sin cobertura`);
    }
    return huecos.map((h) => ({
      tipo: 'CREAR' as const,
      url: undefined,
      query: h.consulta,
      // No son impresiones nuestras: es demanda del mercado. Prioridad = volumen.
      impresiones: 0,
      clics: 0,
      ctr: 0,
      posicion: 0,
      prioridad: h.volumen,
      motivo: h.motivo,
    }));
  } catch (e) {
    log(`  AVISO: huecos de demanda fallaron (${e instanceof Error ? e.message : String(e)}) — el ciclo continúa`);
    return [];
  }
};

const colaB = sinCaptar
  .filter((c) => !temaExcluido(c.query))
  .filter((c) => !piezaParaConsulta(c.query))
  .filter((c) => !compiteConPiezaReciente(c.query))
  .sort((a, b) => b.impressions - a.impressions)
  .slice(0, 12)
  .map((c) => ({
    tipo: 'CREAR' as const,
    url: undefined as string | undefined,
    query: c.query,
    impresiones: c.impressions,
    clics: c.clicks,
    ctr: c.ctr,
    posicion: c.position,
    prioridad: c.impressions,
    motivo: `${c.impressions.toLocaleString('es-MX')} impresiones y ninguna página del blog la atiende`,
  }));

// Un tema pedido a mano entra siempre: es una orden editorial, no una inferencia.
const colaBTemas = temasNuevos
  .filter((t) => !consultaResuelta(t))
  .map((t) => ({
    tipo: 'CREAR' as const,
    url: undefined as string | undefined,
    query: t,
    impresiones: 0,
    clics: 0,
    ctr: 0,
    posicion: 0,
    prioridad: 0,
    motivo: 'tema pedido a mano: se produce aunque Search Console no lo vea todavía',
  }));
colaB.unshift(...colaBTemas);

// El carril de creación completa su cola con demanda que Search Console no ve:
// temas que la gente busca, que el blog no cubre y que sabemos que podemos ganar.
// Va detrás de lo probado (impresiones propias y temas pedidos a mano): si no hay
// huecos, la cola queda como estaba.
if (soloCrear) {
  const deDemanda = await huecosConAhrefs();
  if (deDemanda.length > 0) {
    colaB.push(...deDemanda);
    log(`  cola de creación: ${colaB.length} candidata(s), ${deDemanda.length} de demanda`);
  }
}

// Racha de los últimos trabajos completados, leída del estado: no hace falta
// guardar nada nuevo.
const { intervencionesSeguidas, creacionesSeguidas } = (() => {
  const recientes = Object.values(state.jobs)
    .filter((j) => j.marketId === marketId && isCompleted(j.status))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  let intervenciones = 0;
  let creaciones = 0;
  for (const j of recientes) {
    const esIntervencion = j.id.includes('intervencion') || j.kind === 'intervencion';
    if (esIntervencion) {
      if (creaciones > 0) break;
      intervenciones += 1;
    } else {
      if (intervenciones > 0) break;
      creaciones += 1;
    }
  }
  return { intervencionesSeguidas: intervenciones, creacionesSeguidas: creaciones };
})();

// Un tema pedido a mano manda sobre la rotación.
const turno =
  temasNuevos.length > 0
    ? { turno: 'CREAR' as const, motivo: `tema pedido a mano: «${temasNuevos[0]}»` }
    : elegirTurno({
        intervencionesSeguidas,
        creacionesSeguidas,
        candidatasA: colaA.length,
        candidatasB: colaB.length,
      });

log('');
log(`colas: intervenir ${colaA.length} · crear ${colaB.length}`);
for (const c of colaA.slice(0, 3)) log(`  A · ${c.url?.replace('https://blog.alegra.com', '')} · ${c.motivo}`);
if (colaA.length > 3) log(`  A · … ${colaA.length - 3} más`);
if (colaB[0]) log(`  B · «${colaB[0].query}» · ${colaB[0].motivo}`);
log(turno ? `TURNO: ${turno.turno} (${turno.motivo})` : 'TURNO: ninguna cola tiene candidatas');

const enEspera = (o: { best: string | null; c: { query: string } }): number | null => {
  const clave = o.best ? claveDePagina(o.best) : `q:${o.c.query.toLowerCase()}`;
  const ultimo = ultimaIntervencion.get(clave);
  if (!ultimo) return null;
  const dias = (Date.now() - new Date(ultimo).getTime()) / 86_400_000;
  return dias < ENFRIAMIENTO_DIAS ? Math.ceil(ENFRIAMIENTO_DIAS - dias) : null;
};

let pendientes = conMezcla.filter((o) => {
  if (yaHechas.has(idDe(o)) && !flag('repetir')) return false;
  if (agotadas.has(idDe(o)) && !flag('repetir')) return false;
  // `--repetir` reintenta lo que falló o quedó agotado, pero NO salta el
  // enfriamiento: una página editada hace tres días vuelve al radar cuando su
  // ventana lo permita, no porque se relance la corrida a mano.
  if (o.decision === 'INTERVENIR' && enEspera(o) !== null) return false;
  return true;
});
const apartadas = conMezcla.filter((o) => !pendientes.includes(o));

// ── Restauración: una URL con historial que hoy responde 404 ───────────────
// Va antes del ranking porque una página muerta no compite con una oportunidad
// de CTR: la tapa. El estado lo escribe scripts/urls-rojas.ts y solo vale si es
// reciente: publicar sobre una comprobación vieja puede duplicar una página que
// ya se arregló.
const estadoRojas = (() => {
  try {
    return JSON.parse(
      readFileSync(join(ROOT, 'data', 'estado', 'urls-rojas', `${marketId}.json`), 'utf8'),
    ) as EstadoUrlsRojas;
  } catch {
    return null;
  }
})();
// Interruptor: EDITORIAL_RESTAURACION=0 apaga la restauración por completo.
// Publicar un borrador es una decisión editorial; si alguna vez no se quiere,
// no debería depender de recordar el nombre de una variable.
const restauracionActiva = (process.env.EDITORIAL_RESTAURACION ?? '1') !== '0';
let restauracion = restauracionActiva ? elegirRestauracion(estadoRojas) : null;
if (!restauracionActiva) log('restauración desactivada por EDITORIAL_RESTAURACION=0');
if (!restauracion && !offline && restauracionActiva) {
  // El archivo del detector puede no existir (contenedor nuevo, o el semanal
  // nunca corrió). El ciclo no espera a nadie: comprueba él mismo las páginas
  // con más impresiones y, si una murió, la restaura en la misma corrida.
  // Ventana propia de 90 días, no la de oportunidad: una página que murió hace
  // dos meses tiene CERO impresiones en los últimos 28 días, y por eso nadie la
  // ve. Aquí se busca justo lo contrario: historial que ya no se está cobrando.
  const ventanaRojas = windowEndingAt(reportingCutoff(now, 3), 90);
  const paginas = await (async () => {
    const { token } = await getGscAccessToken(now);
    const r = await querySearchAnalytics({
      accessToken: token,
      siteUrl: market.gscProperty,
      window: ventanaRojas,
      dimensions: ['page'],
      pageContains: market.basePath || '/',
      rowLimit: 2000,
      maxRows: 2000,
    });
    return (r.rows ?? []).map((f) => {
      const fila = f as { page?: string; keys?: string[]; impressions?: number; clicks?: number };
      return {
        url: String(fila.page ?? fila.keys?.[0] ?? ''),
        impresiones: Number(fila.impressions ?? 0),
        clics: Number(fila.clicks ?? 0),
      };
    });
  })();
  const rojas = await buscarRota(paginas, { top: 12 });
  if (rojas?.restauracion) {
    restauracion = rojas.restauracion;
    log(`  urls rojas: ${rojas.comprobadas} comprobadas · ${rojas.rotas} rota(s)`);
    // La consulta real que sostenía la página, no las palabras del slug: es la
    // keyword del brief y del título.
    const { token } = await getGscAccessToken(now);
    const q = await querySearchAnalytics({
      accessToken: token,
      siteUrl: market.gscProperty,
      window: ventanaRojas,
      dimensions: ['query'],
      pageContains: restauracion.slug,
      rowLimit: 50,
      maxRows: 50,
    });
    const fila = (q.rows ?? [])[0] as { query?: string; keys?: string[] } | undefined;
    const mejor = String(fila?.query ?? fila?.keys?.[0] ?? '').trim();
    if (mejor) restauracion = { ...restauracion, consulta: mejor };
  }
}
if (restauracion && !forzar) {
  log('');
  log(`RESTAURACIÓN: ${explicarRestauracion(restauracion)}`);

  // Si la entrada existe en WordPress pero está en borrador, no hay nada que
  // redactar: se publica tal cual y la URL vuelve. Redactar encima destruiría un
  // artículo terminado (Venezuela, RIF: 1.405 palabras, 10 H2 y 2 tablas en
  // borrador desde el 7-sep) y costaría decenas de miles de tokens.
  const entradaRestaurable =
    wpCfg && !offline ? await buscarEntradaPorSlug(wpCfg, restauracion.slug, market.wpPostTypes) : null;

  if (entradaRestaurable && accionSobreExistente(entradaRestaurable.status) === 'publicar') {
    log(`  existe en WordPress como «${entradaRestaurable.status}» (id ${entradaRestaurable.id}): se publica tal cual, sin redactar`);
    if (flag('plan')) {
      log('  PLAN: se publicaría ese borrador y se escribiría Rank Math. Cero tokens.');
    } else if (wpCfg) {
      const publicado = await publicarEntrada(wpCfg, entradaRestaurable.id);
      if (!publicado.ok) {
        log(`  ✖ no se pudo publicar: ${publicado.error}`);
        await avisar(
          `⚠️ ${marketId.toUpperCase()} · no se pudo restaurar ${restauracion.slug}` + String.fromCharCode(10, 10) + `${publicado.error}`,
        );
        process.exit(1);
      }
      let meta = 'Rank Math: sin título que copiar';
      if (entradaRestaurable.title) {
        const rm = await guardarMetaSeo(wpCfg, entradaRestaurable.id, {
          titulo: entradaRestaurable.title,
          descripcion: entradaRestaurable.excerpt || entradaRestaurable.title,
          keyword: restauracion.consulta,
        });
        meta = rm.ok ? 'Rank Math: meta título, meta descripción y keyword foco guardados' : `Rank Math: NO se guardó — ${rm.error}`;
      }
      const link = publicado.link ?? restauracion.url;
      log(`  publicado: ${link}`);
      log(`  ${meta}`);
      const jobR = touch(createJob(marketId, 'nuevo', restauracion.consulta, now), 'publicado', {
        status: 'hecho',
        decision: 'RESTAURAR',
        reason: `se publicó la entrada que estaba en «${entradaRestaurable.status}»`,
        result: { slug: restauracion.slug, url: link, publicacion: { link } },
      });
      state.jobs[jobR.id] = jobR;
      saveState(STATE_PATH, state);
      await avisar(
        [
          `♻️ ${marketId.toUpperCase()} · URL restaurada`,
          '',
          link,
          '',
          `Estaba en «${entradaRestaurable.status}» y acumulaba ${Math.round(restauracion.impresiones).toLocaleString('es-MX')} impresiones en 90 días.`,
          'Se publicó el artículo que ya existía, sin redactar nada nuevo. Cero tokens.',
        ].join(String.fromCharCode(10)),
      );
      process.exit(0);
    }
  }

  pendientes.unshift({
    c: {
      query: restauracion.consulta,
      impressions: restauracion.impresiones,
      clicks: restauracion.clics,
      ctr: restauracion.impresiones > 0 ? restauracion.clics / restauracion.impresiones : 0,
      position: 0,
    },
    veredicto: 'ROTA',
    decision: 'CREAR_CON_ACTIVO',
    motivo: `restaurar la URL rota (HTTP ${restauracion.http ?? 404}) que acumulaba ${Math.round(restauracion.impresiones)} impresiones: se publica en el mismo slug`,
    volumen: null,
    serpRank: null,
    prioridad: restauracion.impresiones,
    prioridadAjustada: restauracion.impresiones,
    best: null,
    funnel: 'TOFU',
    mixedTool: false,
    bucket: 'tofu',
  } as unknown as (typeof pendientes)[number]);
} else if (restauracion) {
  log(`
RESTAURACIÓN disponible (${restauracion.url}), pero se pidió --forzar: manda el forzado`);
}

// Modo plan: muestra el ranking y se detiene antes de crear trabajo, investigar
// o redactar. Sirve para decidir el tema del día sin gastar en el modelo.
if (flag('plan')) {
  log('');
  log('RANKING (lo que el motor haría hoy, sin redactar):');
  for (const o of [...conMezcla].sort((a, b) => b.prioridadAjustada - a.prioridadAjustada)) {
    const espera = o.decision === 'INTERVENIR' ? enEspera(o) : null;
    const marca = yaHechas.has(idDe(o)) ? '· YA HECHO (no se toca)' : espera !== null ? `· EN ESPERA (${espera} días)` : '';
    log(
      `  ${String(o.prioridadAjustada).padStart(8)} · ${o.decision.padEnd(16)} [${o.funnel}/${o.bucket}] ${o.c.query} ${marca}`,
    );
    if (o.decision === 'INTERVENIR') log(`           ${o.c.impressions} impresiones · ${o.c.clicks} clics · ctr ${(o.c.ctr * 100).toFixed(2)}%`);
    log(`           → ${o.motivo.slice(0, 190)}`);
  }
  log('');
  log(`evaluadas: ${conMezcla.length} · ya trabajadas: ${apartadas.length} · disponibles: ${pendientes.length}`);
  // El plan tiene que mostrar la MISMA elección que hará la corrida real:
  // `pendientes` conserva el orden de entrada y la corrida ordena por
  // prioridadAjustada (crear primero, luego intervenir).
    // El siguiente sale del TURNO (cola A o cola B), no del ranking: `--plan` tiene
  // que enseñar la misma decisión que va a tomar la corrida real.
  const siguienteCola = turno?.turno === 'CREAR' ? colaB[0] : colaA[0];
  if (siguienteCola) {
    log(
      turno?.turno === 'CREAR'
        ? `SIGUIENTE: «${siguienteCola.query}» → CREAR (${siguienteCola.prioridad} impresiones libres)`
        : `SIGUIENTE: ${siguienteCola.url} → INTERVENIR (${siguienteCola.prioridad} clics/mes)`,
    );
  } else {
    log('SIGUIENTE: ninguna de las dos colas tiene candidatas');
  }
  // La etapa 1 se adelanta para verla sin gastar. Una creación no tiene URL
  // todavía: no hay nada que previsualizar.
  const objetivoEtapa1 = turno?.turno === 'CREAR' ? undefined : siguienteCola?.url;
  if (objetivoEtapa1 && !offline) {
    try {
      const { token } = await getGscAccessToken(now);

      // Quien atiende de verdad la consulta: la misma correccion que aplica la
      // corrida real. Aqui solo se muestra, para verlo sin gastar.
      const ruta = (u: string): string => u.replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '').toLowerCase();
      let objetivo = objetivoEtapa1;
      try {
        const rq = await querySearchAnalytics({
          accessToken: token,
          siteUrl: market.gscProperty,
          window: windowEndingAt(reportingCutoff(now, 3), 90),
          dimensions: ['page'],
          queryEquals: siguienteCola!.query,
          rowLimit: 1_000,
          maxRows: 5_000,
        });
        const duenoPlan = elegirDueno((rq.rows ?? []) as Array<Record<string, unknown>>, {
          basePath: market.basePath || '/',
          host: market.host,
        });
        if (duenoPlan && ruta(duenoPlan.url) !== ruta(objetivoEtapa1)) {
          objetivo = duenoPlan.url;
          log(
            `OBJETIVO (plan): el dueño de «${siguienteCola!.query}» es ${duenoPlan.url} ` +
              `(${duenoPlan.impresiones.toLocaleString('es-MX')} impresiones · posición ${duenoPlan.posicion.toFixed(1)}); ` +
              `la cola propone ${objetivoEtapa1}`,
          );
        }
      } catch {
        log('OBJETIVO (plan): no se pudo comprobar el dueño');
      }

      const comun = {
        accessToken: token,
        siteUrl: market.gscProperty,
        dimensions: ['page', 'query'] as Array<'page' | 'query'>,
        pageContains: new URL(objetivo).pathname.replace(/\/+$/, ''),
        rowLimit: 2_000,
        maxRows: 5_000,
      };
      const rAct = await querySearchAnalytics({ ...comun, window });
      const anterior = windowEndingAt(reportingCutoff(new Date(window.start), 1), 28);
      const rPrev = await querySearchAnalytics({ ...comun, window: anterior });
      const slugVivo = new URL(objetivo).pathname.split('/').filter(Boolean).pop() ?? '';
      const vivo = wpCfg ? await fetchLivePost(wpCfg, slugVivo, market.wpPostTypes) : null;
      // El cambio mas reciente manda: una pieza publicada en 2023 y editada ayer
      // tampoco tiene senal todavia.
      const fechasPlan = [vivo?.publicado, vivo?.modified].filter((f): f is string => Boolean(f));
      const fechaPlan = fechasPlan.sort().at(-1) ?? '';
      const diasPlan = fechaPlan ? Math.floor((now.getTime() - new Date(fechaPlan).getTime()) / 86_400_000) : null;
      const ev1 = evidenciaDesdeFilas({
        market: marketId,
        url: objetivo,
        filasActuales: (rAct.rows ?? []) as Array<Record<string, unknown>>,
        filasPrevias: (rPrev.rows ?? []) as Array<Record<string, unknown>>,
        html: vivo?.content,
        diasPublicada: diasPlan,
      });

      if (ev1.consultas.length === 0) {
        log('ETAPA 1: la URL no devuelve filas propias en Search Console — no se filtra');
      } else {
        const v1 = decidirEstrategia(ev1);
        log(
          `ETAPA 1 sobre esa URL: ${v1.decision}${v1.alcance ? ` (alcance ${v1.alcance})` : ''} · ${v1.prioridad} · ${v1.motivos[0] ?? ''}`,
        );
        if (v1.decision === 'MANTENER' || v1.decision === 'DESCARTAR') {
          log('-> la corrida real terminaria aqui, con 0 tokens');
        }
      }
    } catch {
      log('ETAPA 1: no se pudo evaluar en modo plan');
    }
  }

  log('nada se creó, nada se escribió');
  process.exit(0);
}

for (const o of conMezcla) {
  log(
    `  ${o.decision.padEnd(16)} ${String(o.prioridadAjustada).padStart(8)} · [${o.funnel}/${o.bucket}] ${o.c.query.slice(0, 44)}`,
  );
}

const crear = pendientes.filter((o) => o.decision === 'CREAR_CON_ACTIVO').sort((a, b) => b.prioridadAjustada - a.prioridadAjustada);
const intervenir = pendientes.filter((o) => o.decision === 'INTERVENIR').sort((a, b) => b.prioridadAjustada - a.prioridadAjustada);
type OportunidadElegida = (typeof pendientes)[number];
/** Convierte un candidato de cola en la oportunidad que espera el resto del ciclo. */
const comoOportunidad = (c: (typeof colaA)[number]): OportunidadElegida => {
  const esCrear = c.tipo === 'CREAR';
  return {
    c: { query: c.query, impressions: c.impresiones, clicks: c.clics, ctr: c.ctr, position: c.posicion },
    veredicto: esCrear ? 'CREATE' : 'INTERVENE',
    decision: esCrear ? 'CREAR_CON_ACTIVO' : 'INTERVENIR',
    motivo: c.motivo,
    volumen: null,
    serpRank: null,
    prioridad: c.prioridad,
    prioridadAjustada: c.prioridad,
    best: c.url ?? null,
    funnel: classifyFunnel(c.query).funnel,
    mixedTool: false,
    bucket: 'tofu',
  } as unknown as OportunidadElegida;
};

// El turno manda: intervenir trabaja una PÁGINA de la cola A; crear, una consulta
// libre de la cola B. El embudo sigue decidiendo cuando el turno no tiene
// candidata, para que una cola vacía no bloquee el día.
let elegida: OportunidadElegida | undefined = forzar ? pendientes.find((o) => o.c.query.includes(forzar)) : undefined;
if (!elegida) {
  // El carril recorta lo que este proceso puede tomar: el de creación no
  // interviene y el de optimización no crea.
  const colaDelCarril = soloOptimizar ? colaA[0] : colaB[0];
  const deLaCola = forzar ? undefined : colaDelCarril;
  if (deLaCola) {
    elegida = comoOportunidad(deLaCola);
    log(`  turno aplicado: ${turno?.turno} · «${deLaCola.query}»`);
  } else {
    elegida = soloOptimizar ? intervenir[0] : soloCrear ? crear[0] : (crear[0] ?? intervenir[0]);
  }
}

if (!elegida) {
  log(`\nNo hay oportunidad accionable en esta ventana (carril ${CARRIL_EFECTIVO}): todas quedaron en DESCARTAR, NECESITA_DATOS o ya están hechas.`);
  if (apartadas.length > 0) log(`Ya trabajadas en este mercado: ${apartadas.map((o) => `«${o.c.query}»`).join(', ')}`);
  log('No se genera nada. El estado queda registrado para la próxima corrida.');
  process.exit(0);
}

log(`\nELEGIDA: «${elegida.c.query}» → ${elegida.decision} (prioridad ${elegida.prioridadAjustada})`);
log(`motivo: ${elegida.motivo}`);

// ── 1.b EL DUEÑO DE LA CONSULTA, NO EL PARECIDO DE SLUG ────────────────────
/**
 * El selector proponia la URL cuyo titulo o slug se parece a la consulta. Caso
 * real: «facturador gratuito» apuntaba a /panama/alternativas-al-facturador-gratuito
 * (7 impresiones en 90 dias) mientras la duena de esas busquedas es
 * /panama/facturador-gratuito-dgi (4.839). Intervenir la equivocada explica por
 * que el CTR no se movia.
 *
 * Aqui se pregunta a Search Console quien recibe las impresiones de la consulta,
 * con ventana de 90 dias y solo el blog del mercado.
 */
const rutaComparable = (u: string): string =>
  u.replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '').toLowerCase();

const duenioDeLaConsulta = await (async () => {
  if (offline || !wpCfg || elegida.decision !== 'INTERVENIR') return null;
  try {
    const { token } = await getGscAccessToken(now);
    const r = await querySearchAnalytics({
      accessToken: token,
      siteUrl: market.gscProperty,
      window: windowEndingAt(reportingCutoff(now, 3), 90),
      dimensions: ['page'],
      queryEquals: elegida.c.query,
      rowLimit: 1_000,
      maxRows: 5_000,
    });
    return elegirDueno((r.rows ?? []) as Array<Record<string, unknown>>, {
      basePath: market.basePath || '/',
      host: market.host,
    });
  } catch (e) {
    log(`dueño de la consulta: no se pudo comprobar (${e instanceof Error ? e.message : String(e)}) — se usa la URL del selector`);
    return null;
  }
})();

if (duenioDeLaConsulta && elegida.best && rutaComparable(duenioDeLaConsulta.url) !== rutaComparable(elegida.best)) {
  log(
    `OBJETIVO CORREGIDO: «${elegida.c.query}» lo atiende ${duenioDeLaConsulta.url} ` +
      `(${duenioDeLaConsulta.impresiones.toLocaleString('es-MX')} impresiones · posición ${duenioDeLaConsulta.posicion.toFixed(1)}); ` +
      `el selector proponía ${elegida.best}`,
  );
}

// ── 2.b UTILIDAD Y CANIBALIZACIÓN (bloque 3) ───────────────────────────────
sep('2.b Utilidad y canibalización');

// (paginaActual y paginaPrevia ya se bajaron antes de priorizar)

// La tabla del mercado trae 25.000 filas: la URL duena puede quedar fuera del
// corte. Sin filas propias, evaluarUrl responde NEEDS_DATA y no hay intervencion.
if (
  duenioDeLaConsulta &&
  !offline &&
  !paginaActual.rows.some((r) => rutaComparable(String(r.page ?? '')) === rutaComparable(duenioDeLaConsulta.url))
) {
  try {
    const { token } = await getGscAccessToken(now);
    const rutaDuenia = new URL(duenioDeLaConsulta.url).pathname.replace(/\/+$/, '');
    const anterior = windowEndingAt(reportingCutoff(new Date(window.start), 1), 28);
    const pedir = (w: typeof window) =>
      querySearchAnalytics({
        accessToken: token,
        siteUrl: market.gscProperty,
        window: w,
        dimensions: ['page', 'query'],
        pageContains: rutaDuenia,
        rowLimit: 2_000,
        maxRows: 5_000,
      });
    const [propiaAct, propiaPrev] = await Promise.all([pedir(window), pedir(anterior)]);
    paginaActual.rows.push(...propiaAct.rows);
    paginaPrevia.rows.push(...propiaPrev.rows);
    log(`filas propias de la URL dueña: ${propiaAct.rows.length}`);
  } catch (e) {
    log(`filas de la URL dueña: no se pudieron traer (${e instanceof Error ? e.message : String(e)})`);
  }
}

const perfiles = resolverCanibalizacion(marcarCanibalizacion(
  construirPerfiles({
    // La selección se mide con la ventana de 90 días, igual que la cola y la
    // etapa 1. Antes se construía con 28 y la misma página podía ser «sana» para
    // el selector e «intervenir» para la cola en la misma corrida.
    actual: pagina90.rows
      // Las fichas del glosario no son artículo: no se intervienen. Antes la
      // corrida proponía trabajar /venezuela/glosario/desglose (10 clics/mes) y
      // dejaba sin tocar las páginas grandes.
      .filter((r) => (r.page ?? '').length > 0 && (r.query ?? '').length > 0 && !/\/glosario\//i.test(String(r.page ?? '')))
      .map((r) => ({ page: r.page as string, query: r.query as string, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
    previa: paginaPrevia90.rows
      .filter((r) => (r.page ?? '').length > 0 && (r.query ?? '').length > 0)
      .map((r) => ({ page: r.page as string, query: r.query as string, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position })),
    marketId,
    basePath: market.basePath || '/',
    host: market.host,
    dias: 90,
    inventario: inventario.map((i) => ({
      url: i.url,
      ...(i.modified ? { modified: i.modified } : {}),
      ...(i.type ? { type: i.type } : {}),
      ...(i.date ? { date: i.date } : {}),
    })),
  })),
);
// ── 2.a-bis RADAR DE NOVEDADES OFICIALES ───────────────────────────────────
/**
 * Antes de elegir, el mercado se entera de lo que publicó la autoridad. Una
 * novedad que deja mal un dato publicado se convierte en `override` (fuente
 * oficial + dato concreto) y esa página pasa al frente aunque su CTR sea sano.
 * Sin fuente legible el radar se declara inactivo y el ciclo sigue igual.
 */
const rutaNovedades = join(ROOT, 'config', 'novedades', `${marketId}.json`);
let radar: ResultadoRadar | null = null;
if ((process.env.EDITORIAL_NOVEDADES ?? '1') !== '0' && existsSync(rutaNovedades)) {
  try {
    const cfgNov = JSON.parse(readFileSync(rutaNovedades, 'utf8')) as ConfigNovedades;
    radar = await aplicarNovedades({
      market: marketId,
      perfiles,
      config: cfgNov,
      cachePath: join(ROOT, 'data', 'estado', 'novedades', `${marketId}.json`),
      manualPath: join(ROOT, 'data', 'entrada', 'novedades', `${marketId}.jsonl`),
      hoy: now,
      offline,
      leerArticulo: async (url) => {
        if (!wpCfg) return null;
        const slug = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
        try {
          const vivo = await fetchLivePost(wpCfg, slug, market.wpPostTypes);
          return vivo?.content ?? null;
        } catch {
          return null;
        }
      },
      evaluar: ({ novedad, paginas }) => evaluarNovedad(cfgLlm, novedad, paginas),
      proponer: (novedad) => proponerArticuloNuevo(cfgLlm, novedad),
      log: (m) => log(m),
    });
    log(
      radar.activo
        ? `novedades: ${radar.revisadas} titulares · ${radar.candidatas} candidata(s) · ${radar.aplicadas.length} dato(s) por corregir · ${radar.creaciones.length} artículo(s) nuevo(s) · ${radar.revisiones.length} ley(es) cubierta(s) por revisar`
        : `novedades: inactivo (${radar.motivo})`,
    );
    for (const a of radar.aplicadas) {
      log(`  ⚑ ${a.url.replace('https://blog.alegra.com', '')} — ${a.dato}`);
    }
    // La ley cambió y ya tenemos pieza: no se escribe sola, se pone a la vista.
    for (const rv of radar.revisiones) {
      log(`  ⚖ revisar ${rv.url.replace('https://blog.alegra.com', '')} — ${rv.titulo.slice(0, 90)} (${rv.fuente})`);
    }
    for (const c of radar.creaciones) {
      log(`  ✎ ${c.consulta} (${c.fuenteNombre})`);
    }
  } catch (e) {
    log(`novedades: no se pudo correr (${e instanceof Error ? e.message : String(e)}) — el ciclo continúa`);
  }
}
// Configuración editorial del mercado: umbrales, mínimo de evidencia y si se
// admite el volumen de Ahrefs cuando GSC no llega (Venezuela).
const editorial = (market as unknown as { editorial?: Partial<typeof CONFIG_POR_DEFECTO> }).editorial ?? {};
const cfgSel = { ...CONFIG_POR_DEFECTO, ...editorial, cooldownDias: ENFRIAMIENTO_DIAS };

// Criterios de revisión del mercado. Viajan al brief y al artículo: son lo que el
// texto tiene que poder superar, no la norma que el texto puede afirmar.
const controlesMercado = cargarControles(join(ROOT, 'config', 'editorial'), marketId);
const bloqueControlesMercado = bloqueControles(controlesMercado, marketId);
if (bloqueControlesMercado) {
  log(
    `controles de revisión: ${controlesMercado.generales.length} general(es) · ${controlesMercado.mercado.length} de ${marketId.toUpperCase()}`,
  );
}

// Prioridades editoriales del mercado: encargos con fecha que la corrida debe ver
// aunque Search Console no muestre demanda. Se registran siempre, se trabajen o no.
const prioridadesMercado = cargarPrioridades(
  join(ROOT, 'config', 'editorial'),
  marketId,
  `https://${market.host}${market.basePath || ''}/`,
);
for (const a of avisosDescarte) log(`  ${a}`);
for (const linea of prioridadesAlAviso(prioridadesMercado)) log(`prioridad ${linea}`);
for (const p of perfiles) {
  const vols = p.consultas.map((c) => volumenes.get(c.query.toLowerCase()) ?? 0);
  const maximo = vols.reduce((a, b) => Math.max(a, b), 0);
  if (maximo > 0) p.volumenMax = maximo;
}
log(`política editorial: intervenir ≥${cfgSel.umbralIntervencion} · evidencia ${cfgSel.impresionesMinimas} imp${cfgSel.usarVolumenAhrefs ? ` o ${cfgSel.volumenMinimoAhrefs} búsquedas/mes` : ''}`);

// ── Calendario editorial: fechas que se repiten cada año ────────────────────
// Search Console no avisa de lo que todavía no ha pasado y el radar de novedades
// no cubre una temporada: cuando el aguinaldo se busca, la ventana ya está
// encima. El calendario abre la ventana con anticipación y convierte la fecha en
// una razón para intervenir la pieza (o para crearla si no existe), sin gastar
// un token en decidirlo.
const calendarioCfg = cargarCalendario(join(ROOT, 'config', 'calendario'), marketId);
let calendario: ResultadoCalendario | null = null;
if ((process.env.EDITORIAL_CALENDARIO ?? '1') !== '0' && calendarioCfg.activo) {
  calendario = aplicarCalendario(calendarioCfg, perfiles, now, {
    inventario,
    enfriamiento: (url) => {
      // `norm` se define más abajo en este archivo: usarlo aquí rompía la corrida
      // entera con «Cannot access 'norm' before initialization».
      const p = perfiles.find((x) => normalizarUrl(x.url) === normalizarUrl(url));
      const desde = p?.ultimaIntervencion ?? p?.modified;
      if (!desde) return null;
      const dias = Math.floor((now.getTime() - new Date(desde).getTime()) / 86_400_000);
      const resto = cfgSel.cooldownDias - dias;
      return resto > 0 ? resto : null;
    },
  });
  log(
    `temporada: ${calendario.aplicados.length} pieza(s) a actualizar · ${calendario.creaciones.length} propuesta(s) nueva(s)`,
  );
  for (const a of calendario.avisos) log(`  ${a}`);
}
// Propuestas del calendario primero: son deterministas y no cuestan modelo.
const creacionesDisponibles = [...(calendario?.creaciones ?? []), ...(radar?.creaciones ?? [])];

const conCanibalizacion = perfiles.filter((p) => p.canibalizacion === 'PENDIENTE').length;
log(`filas GSC page+query · actual ${pagina90.rows.length} · previa ${paginaPrevia90.rows.length}`);
log(`páginas con datos de página+consulta: ${perfiles.length} · con canibalización pendiente: ${conCanibalizacion}`);

if (process.env.EDITORIAL_DEBUG_SELECCION === '1') {
  const orden = perfiles
    .map((p) => ({ p, d: evaluarUrl(p, now, cfgSel, ultimaIntervencion) }))
    .sort((a, b) => (b.d.puntuacion?.total ?? 0) - (a.d.puntuacion?.total ?? 0))
    .slice(0, 6);
  for (const x of orden) {
    log(`  · ${x.d.estado} ${x.d.puntuacion?.total ?? 0}/100 ${x.p.url} (${x.p.tipo ?? '?'}) ${x.d.motivo.slice(0, 70)}`);
  }
}

// Una sola fuente de verdad: si el embudo eligió una consulta, la intervención
// va sobre SU url. Antes el selector puntuaba todas las páginas y devolvía otra
// distinta: la consulta era «constancia fiscal» y se reescribía «comprobante de
// pago». La consulta y la URL nunca pueden venir de sitios diferentes.
let urlObjetivo: string | undefined =
    (elegida.decision === 'INTERVENIR' ? (duenioDeLaConsulta?.url ?? elegida.best) : undefined) ?? undefined;
const norm = (u: string): string => normalizarUrl(u);
const perfilesObjetivo = urlObjetivo ? perfiles.filter((p) => norm(p.url) === norm(urlObjetivo as string)) : [];
// Si el embudo eligió CREAR (hay hueco de contenido), evaluar páginas aquí anula
// esa decisión: Panamá, 6-nov, eligió crear «cufe» con 1.100 búsquedas/mes y la
// corrida terminó cambiando el título de «ruc-panama». Cada cosa manda en su
// terreno: hueco → artículo nuevo; consulta con URL → esa URL.
const embudoQuiereCrear = elegida.decision === 'CREAR_CON_ACTIVO' && !urlObjetivo;
/** La corrida se convirtió en intervención porque la creación estaba bloqueada. */
let intervencionForzada = false;
/** Lead magnet propuesto en esta corrida: se muestra también si el artículo falla. */
let propuestaLeadAviso: string | null = null;
let decision: Decision = embudoQuiereCrear
  ? ({
      estado: 'CREATE_CANDIDATE',
      motivo: elegida.motivo,
      hipotesis: {
        problema: `no existe una pieza que responda a «${elegida.c.query}»`,
        consulta: elegida.c.query,
        cambioMinimo: `crear un artículo que responda a «${elegida.c.query}» con la keyword en título, H1 y primer párrafo`,
        porQue: elegida.motivo,
        noTocar: ['URL de las entradas existentes'],
        kpi: 'impresiones y clics de la URL nueva a 90 días',
        revisionDias: 90,
      },
    } as unknown as Decision)
  : elegirTrabajoDelDia(
      urlObjetivo ? (perfilesObjetivo.length > 0 ? perfilesObjetivo : []) : perfiles,
      now, cfgSel, ultimaIntervencion,
    );
if (embudoQuiereCrear) log(`  el embudo eligió crear contenido para «${elegida.c.query}»: no se evalúan páginas de otras consultas`);
if (urlObjetivo) {
  if (perfilesObjetivo.length === 0) {
    decision = { estado: 'NEEDS_DATA', url: urlObjetivo, motivo: `la consulta ganadora «${elegida.c.query}» apunta a una URL sin datos page+query en GSC: no se reescribe a ciegas` };
  } else if (decision.url && norm(decision.url) !== norm(urlObjetivo)) {
    log(`  AVISO: el selector propuso ${decision.url} y se descarta: la consulta ganadora vive en ${urlObjetivo}`);
    decision = evaluarUrl(perfilesObjetivo[0]!, now, cfgSel, ultimaIntervencion);
  }
  log(`  objetivo fijado por la consulta ganadora: ${urlObjetivo}`);
  // Si la consulta ganadora no deja trabajo, se baja a la SIGUIENTE consulta
  // del mercado cambiando el trabajo completo (no solo la URL): brief, fuentes
  // y plan tienen que hablar de la nueva consulta.
  if (!['UPDATE_CANDIDATE', 'CREATE_CANDIDATE'].includes(decision.estado)) {
    log(`  «${elegida.c.query}» está sana o sin datos (${decision.estado}); se baja a la siguiente consulta`);
    const orden = [...oportunidades].sort((a, b) => b.prioridad - a.prioridad);
    let cambiada = false;
    for (const op of orden) {
      if (op.decision !== 'INTERVENIR' || !op.best) continue;
      if (urlObjetivo && norm(String(op.best)) === norm(urlObjetivo)) continue;
      // Lo ya hecho y lo que está en enfriamiento no es una alternativa: sin
      // esta guarda la corrida bajaba a una consulta ya intervenida y moría en
      // «ya existe y está hecho», con cero acción y cero gasto útil.
      const salto = motivoParaSaltar({ yaHecha: yaHechas.has(idDe(op)), esperaDias: enEspera(op), repetir: flag('repetir') });
      if (salto) {
        log(`  se salta «${op.c.query}»: ${salto}`);
        continue;
      }
      const perfil = perfiles.find((p) => norm(p.url) === norm(String(op.best)));
      if (!perfil) continue;
      // El índice de utilidad antiguo puntúa con criterios que casi siempre dan
      // cero (negocio, urgencia, AEO, clúster) y deja todo en el borde. Si la
      // URL puede recuperar suficientes clics al mes, se trabaja igual.
      const ev = { clics: op.c.clicks, impresiones: op.c.impressions, ctr: op.c.ctr, posicion: op.c.position ?? 0 };
      const pot = potencialClics(ev);
      let d = evaluarUrl(perfil, now, cfgSel, ultimaIntervencion);
      // El fallback por potencial solo corrige un «no» blando del selector. Un
      // DEFERRED_BY_COOLDOWN, un AUDIT_REQUIRED o un NEEDS_DATA son respuestas,
      // no ruido: pisarlas era reintervenir lo que acababa de intervenirse.
      const pisaElSelector = pisablePorPotencial(d.estado);
      if (pisaElSelector && !(d.estado === 'UPDATE_CANDIDATE' && d.hipotesis) && pot >= UMBRAL_POTENCIAL && ev.posicion > 0) {
        d = {
          estado: 'UPDATE_CANDIDATE',
          url: perfil.url,
          motivo: `potencial ≈ ${pot} clics/mes recuperables (CTR ${(ev.ctr * 100).toFixed(2)} % en posición ${ev.posicion.toFixed(1)})`,
          hipotesis: {
            problema: `CTR de ${(ev.ctr * 100).toFixed(2)} % con ${ev.impresiones.toLocaleString('es-MX')} impresiones en posición ${ev.posicion.toFixed(1)}`,
            consulta: op.c.query,
            cambioMinimo: 'title y meta descripción de esta URL',
            porQue: `la URL ya recibe ${ev.impresiones.toLocaleString('es-MX')} impresiones y deja ${pot} clics/mes sobre la mesa`,
            noTocar: ['contenido del artículo', 'tablas', 'imágenes', 'enlaces internos'],
            kpi: `CTR de la URL a 45 días (objetivo ≥ 3 %)`,
            revisionDias: 45,
          },
        } as unknown as typeof d;
      }
      if (d.estado === 'UPDATE_CANDIDATE' && d.hipotesis) {
        elegida = { ...op, bucket: elegida.bucket, prioridadAjustada: op.prioridad };
        decision = d;
        cambiada = true;
        log(`  alternativa: «${op.c.query}» → ${perfil.url}`);
        break;
      }
    }
    if (!cambiada) {
      // Último recurso antes de cerrar el día: el resto de la cola A. La consulta
      // ganadora manda cuando deja trabajo, pero una URL sana no puede dejar sin
      // trabajar a las demás páginas con el snippet hundido. Caso real: el embudo
      // eligió «rfc con homoclave» (sana ese día), /constancia-de-situacion-fiscal
      // estaba en maduración y el aviso terminó en NO_ACTION con 1.900 clics/mes
      // sobre la mesa en otras URLs.
      const alternativa = mejorIntervencionDelMercado(perfiles, now, cfgSel, ultimaIntervencion, elegiblesEtapa1);
      const perfilAlt = alternativa?.url ? perfiles.find((p) => norm(p.url) === norm(alternativa.url!)) : undefined;
      if (alternativa?.url && alternativa.hipotesis && perfilAlt) {
        // La consulta y la URL se cambian juntas: el brief, las fuentes y el plan
        // tienen que hablar de la consulta que de verdad se va a trabajar.
        const consultaAlt =
          alternativa.hipotesis.consulta ||
          [...perfilAlt.consultas].sort((a, b) => b.impressions - a.impressions)[0]?.query ||
          '';
        elegida = {
          ...elegida,
          c: { ...elegida.c, query: consultaAlt },
          best: perfilAlt.url,
          decision: 'INTERVENIR',
          motivo: alternativa.motivo,
        };
        decision = alternativa;
        urlObjetivo = perfilAlt.url;
        log(`  alternativa del mercado: «${consultaAlt}» → ${perfilAlt.url}`);
        log(`  ${alternativa.motivo}`);
      } else {
        log('  ninguna consulta ni página del mercado tiene hipótesis verificable');
        decision = {
          estado: 'NO_ACTION',
          url: urlObjetivo,
          motivo:
            'la consulta ganadora está sana y el mercado no deja ninguna hipótesis verificable: ' +
            'las páginas con brecha están en maduración, en enfriamiento o pendientes de auditoría',
        };
      }
    }
  }
}

// Si no hay nada que intervenir, se mira si falta una pieza: una consulta con
// demanda real y sin URL propia es el único motivo para escribir contenido nuevo.
if (decision.estado !== 'UPDATE_CANDIDATE') {
  const hueco = oportunidades
    .filter((o) => o.decision === 'CREAR_CON_ACTIVO' && (o.volumen ?? 0) >= 500)
    .sort((a, b) => b.prioridad - a.prioridad)[0];
  if (hueco) {
    decision = {
      estado: 'CREATE_CANDIDATE',
      motivo: `hueco real: «${hueco.c.query}» con ${(hueco.volumen ?? 0).toLocaleString('es-MX')} búsquedas/mes y ninguna URL propia que la cubra`,
      hipotesis: {
        problema: `no existe una pieza que responda a «${hueco.c.query}»`,
        consulta: hueco.c.query,
        cambioMinimo: `crear un artículo que responda a «${hueco.c.query}» con la keyword en título, H1 y primer párrafo`,
        porQue: `${(hueco.volumen ?? 0).toLocaleString('es-MX')} búsquedas mensuales sin respuesta propia en el blog`,
        noTocar: ['URL de las entradas existentes'],
        kpi: 'impresiones y clics de la URL nueva a 90 días',
        revisionDias: 90,
      },
    };
  } else {
    // Sin volumen de Ahrefs no hay carril de creación. En Panamá el volumen está
    // apagado en la configuración y en Venezuela Ahrefs no reporta esas consultas:
    // los dos mercados se quedaban sin producir aunque Search Console mostrara
    // consultas con cientos de impresiones y ninguna URL nuestra en el top 15.
    const planB = await planBEnEscalera();
    if (planB) {
      decision = planB.decision;
      elegida = planB.elegida;
      log(`hueco por Search Console: ${planB.detalle}`);
    }
  }
}

// Una novedad oficial sin cobertura es un hueco con fuente: no espera a que
// Search Console muestre demanda. Se escribe el artículo nuevo con esa fuente
// obligatoria y el aviso dice de dónde salió el tema.
let creacionNovedad: CreacionNovedad | null = null;
if (decision.estado !== 'UPDATE_CANDIDATE' && decision.estado !== 'CREATE_CANDIDATE') {
  const nueva = creacionesDisponibles.find((c) => !c.usado) ?? null;
  if (nueva) {
    creacionNovedad = nueva;
    elegida = {
      ...elegida,
      c: { ...elegida.c, query: nueva.consulta },
      best: undefined,
      motivo: nueva.motivo,
      decision: 'CREAR_CON_ACTIVO',
    } as unknown as typeof elegida;
    decision = {
      estado: 'CREATE_CANDIDATE',
      motivo: `novedad oficial sin cobertura: «${nueva.consulta}» (${nueva.fuenteNombre})`,
      hipotesis: {
        problema: `ninguna pieza responde a «${nueva.consulta}» y la autoridad publicó un cambio concreto`,
        consulta: nueva.consulta,
        cambioMinimo: `crear un artículo que responda a «${nueva.consulta}» con la fuente oficial (${nueva.fuenteNombre}) y el dato en el primer bloque`,
        porQue: nueva.motivo,
        noTocar: ['URL de las entradas existentes'],
        kpi: 'impresiones y clics de la URL nueva a 90 días',
        revisionDias: 90,
      },
    };
    log(`  hueco por novedad: «${nueva.consulta}» — ${nueva.motivo}`);
  }
}

// Modo continuo: el trabajo no se detiene si el estricto no encuentra nada.
if (decision.estado !== 'UPDATE_CANDIDATE' && decision.estado !== 'CREATE_CANDIDATE') {
  // El modo continuo también debe respetar el objetivo fijado por la consulta
  // ganadora: antes elegía la mejor página de todo el mercado y deshacía la
  // decisión del embudo (consulta «constancia fiscal», URL «comprobante de pago»).
  // Si la consulta ganadora ya no existe como objetivo (se bajó a otra consulta),
  // manda la URL actual, no la lista calculada antes de cambiar de trabajo.
  const objetivoActual = urlObjetivo
    ? perfiles.filter((p) => elegiblesEtapa1.has(norm(p.url)))
    : perfiles;
  const continuo = elegirContinuo(objetivoActual, now, cfgSel, ultimaIntervencion);

  // ── ÚLTIMO PELDAÑO: REFRESCO ────────────────────────────────────────────
  /**
   * Intervención, creación y novedades pueden no dejar nada: todo en maduración,
   * la consulta con dueño, sin huecos. Antes la corrida terminaba ahí y el
   * mercado se quedaba quieto.
   *
   * Una pieza que ya gana clics siempre admite ponerse al día: vigencia, tabla de
   * datos y preguntas frecuentes con fuente oficial. Aquí se elige la de más
   * clics que no se haya tocado en 7 días y se marca como intervención forzada,
   * que no pasa por el filtro de CTR: el motivo es el dato viejo, no la señal.
   */
  if (!continuo && !offline && wpCfg) {
    const diasSinTocar = (url: string): number => {
      const f = inventario.find((i) => i.url === url) as { modified?: string } | undefined;
      if (!f?.modified) return 999;
      const dias = Math.floor((Date.now() - Date.parse(f.modified)) / 86_400_000);
      return Number.isFinite(dias) ? dias : 999;
    };
    const clicsDe = (p: { consultas?: Array<{ clicks?: number }> }): number =>
      (p.consultas ?? []).reduce((suma, c) => suma + (c.clicks ?? 0), 0);
    const candidata = [...objetivoActual]
      .filter((p) => diasSinTocar(p.url) >= 7)
      .sort((a, b) => clicsDe(b) - clicsDe(a))[0] as
      | { url: string; consultas?: Array<{ clicks?: number; position?: number; query?: string }> }
      | undefined;
    if (candidata) {
      intervencionForzada = true;
      decision = {
        estado: 'UPDATE_CANDIDATE',
        url: candidata.url,
        motivo: 'refresco: ninguna otra vía dio trabajo y esta pieza ya gana clics',
        hipotesis: {
          problema: `la pieza gana ${Math.round(clicsDe(candidata)).toLocaleString('es-MX')} clics al mes en posición ${(candidata.consultas?.[0]?.position ?? 0).toFixed(1)} y puede rendir más con los datos al día`,
          consulta: candidata.consultas?.[0]?.query ?? elegida.c.query,
          cambioMinimo: 'poner al día vigencia, tabla de datos y preguntas frecuentes con fuente oficial, sin tocar URL ni slug',
          porQue: 'intervención, creación y novedades no dejaron trabajo: se refresca la pieza con más clics',
          noTocar: ['URL', 'slug', 'bloques protegidos'],
          kpi: 'clics y posición a 45 días',
          revisionDias: 45,
        },
      } as unknown as Decision;
      urlObjetivo = candidata.url;
      log(`  último peldaño: refresco de ${candidata.url} (sin tocar hace ${diasSinTocar(candidata.url)} días)`);
    }
  }

  if (continuo) {
    decision = continuo;
    if (continuo.url) urlObjetivo = continuo.url;
    if (continuo.hipotesis?.consulta) elegida = { ...elegida, c: { ...elegida.c, query: continuo.hipotesis.consulta } };
  }
}

// ── 2.b-bis NO CREAR SI LA CONSULTA YA TIENE DUEÑO ──────────────────────────
/**
 * Crear una URL para una consulta que ya atiende una entrada es duplicarla.
 * Caso real: el ciclo iba a crear «seniat rif» mientras
 * /venezuela/como-renovar-o-actualizar-el-rif-en-seniat/ acumula 243.232
 * impresiones en posicion 6,8.
 *
 * Ventana de 90 dias, no la de 28 de oportunidad: esa entrada murio hace dos
 * meses y en 28 dias no tiene impresiones, pero sigue siendo la duena. Con la
 * ventana corta el guardian no la veia y la corrida creaba un duplicado.
 *
 * Solo lee Search Console. Si la comprobacion falla, no se crea: sin dato, la
 * opcion segura es no escribir.
 */
if (decision.estado === 'CREATE_CANDIDATE' && !offline) {
  try {
    const { token: tokenD } = await getGscAccessToken(now);
    const r = await querySearchAnalytics({
      accessToken: tokenD,
      siteUrl: market.gscProperty,
      window: windowEndingAt(reportingCutoff(now, 3), 90),
      dimensions: ['page'],
      queryEquals: elegida.c.query,
      rowLimit: 1_000,
      maxRows: 5_000,
    });
    const dueno = elegirDueno((r.rows ?? []) as Array<Record<string, unknown>>, {
      basePath: market.basePath || '/',
      host: market.host,
    });

    if (dueno) {
      log('');
      log(`DUEÑO EXISTENTE: ${explicarDueno(dueno)}`);
      log(`No se crea «${elegida.c.query}»: ya tiene URL. Lo que toca es intervenirla, no duplicarla.`);
      // No se duplica la URL: se optimiza la que ya atiende la consulta. Antes
      // esto solo devolvía el aviso «no se crea» y el mercado se quedaba quieto
      // cuatro mañanas seguidas. Un radar que no trabaja no es un radar.
      const ficha = inventario.find((i) => i.url === dueno.url) as { modified?: string } | undefined;
      const diasEditada = ficha?.modified
        ? Math.floor((Date.now() - Date.parse(ficha.modified)) / 86_400_000)
        : 999;
      if (diasEditada >= 7) {
        intervencionForzada = true;
        decision = {
          estado: 'UPDATE_CANDIDATE',
          url: dueno.url,
          motivo: `«${elegida.c.query}» ya tiene URL: se optimiza la pieza en vez de abrir otra`,
          hipotesis: {
            problema: `la pieza que atiende «${elegida.c.query}» está en posición ${dueno.posicion.toFixed(1)} con ${dueno.impresiones.toLocaleString('es-MX')} impresiones`,
            consulta: elegida.c.query,
            cambioMinimo: `reforzar la respuesta a «${elegida.c.query}» en la URL existente: título, primer bloque y preguntas frecuentes, sin tocar slug ni URL`,
            porQue: `${dueno.impresiones.toLocaleString('es-MX')} impresiones ya llegan a esa URL y la posición ${dueno.posicion.toFixed(1)} deja clics sobre la mesa`,
            noTocar: ['URL', 'slug', 'bloques protegidos'],
            kpi: 'CTR y posición de la URL a 45 días',
            revisionDias: 45,
          },
        } as typeof decision;
        elegida = {
          ...elegida,
          best: dueno.url,
          decision: 'INTERVENIR',
          motivo: `optimizar la URL que ya atiende «${elegida.c.query}»`,
        } as NonNullable<typeof elegida>;
        log(`  en vez de crear: se optimiza ${dueno.url} (editada hace ${diasEditada} días)`);
        if (!flag('dry-run'))
          await avisar(
            [
              `♻️ ${marketId.toUpperCase()} · no se crea: se optimiza la que ya existe`,
              '',
              `Consulta: «${elegida.c.query}»`,
              `URL: ${dueno.url}`,
              `${dueno.impresiones.toLocaleString('es-MX')} impresiones · posición ${dueno.posicion.toFixed(1)}`,
              '',
              'Abrir otra URL competiría con esta. Se refuerza la que ya rankea: sin cambiar slug ni URL.',
            ].join(String.fromCharCode(10)),
          );
      } else {
        const siguiente = await planBEnEscalera();
        if (siguiente) {
          decision = siguiente.decision;
          elegida = siguiente.elegida as NonNullable<typeof elegida>;
          log(`  siguiente candidato: ${siguiente.detalle}`);
        } else {
          saveState(STATE_PATH, state);
          process.exit(0);
        }
      }
    }
  } catch (e) {
    log('');
    log(`dueño: no se pudo comprobar (${e instanceof Error ? e.message : String(e)})`);
    log('No se crea por precaución: sin dato no se abre una URL nueva. Tokens: 0.');
    saveState(STATE_PATH, state);
    process.exit(0);
  }
}

// ── 2.b-ter EL SLUG TAMBIÉN ES UN DUEÑO ─────────────────────────────────────
/**
 * Antes de crear por una consulta, comprobar el SLUG, no solo la consulta.
 *
 * México lo hacía por consulta en Search Console, pero Venezuela quemó 44.321
 * tokens redactando «libro mayor» para descubrir al publicar que
 * `/venezuela/que-es-libro-mayor/` ya existía desde septiembre. La consulta no
 * tenía dueño en Search Console; el slug sí estaba ocupado.
 *
 * Se comprueban las variantes que el propio generador produciría —la consulta
 * sola y con los prefijos de embudo— y se detiene ANTES del brief: sin dato no
 * se abre una URL nueva y sin comprobación no se gasta un token.
 */
let fichaGlosario: { url: string; titulo?: string } | null = null;
if (decision.estado === 'CREATE_CANDIDATE' && wpCfg && !offline) {
  const base = elegida.c.query
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const variantes = [base, `que-es-${base}`, `como-${base}`, `guia-de-${base}`, `precio-de-${base}`];
  let ocupado: { slug: string; link: string; tipo: string; titulo?: string } | null = null;
  try {
    for (const v of variantes) {
      if (!v) continue;
      const existente = await buscarEntradaPorSlug(wpCfg, v, market.wpPostTypes);
      if (!existente || !existente.link) continue;
      // Una ficha de glosario no es dueña de la consulta: es la definición corta
      // del mismo término. Bloquear por ella impedía crear «libro mayor» en
      // Venezuela tres días seguidos. Se crea el artículo y se enlaza la ficha.
      if (esFichaDeGlosario(existente)) {
        fichaGlosario = { url: existente.link, ...(existente.title ? { titulo: existente.title } : {}) };
        log(`ficha de glosario: ${existente.link} — no bloquea; se enlazará en el artículo`);
        continue;
      }
      if (existente.status === 'publish') {
        ocupado = {
          slug: v,
          link: existente.link,
          tipo: existente.type,
          ...(existente.title ? { titulo: existente.title } : {}),
        };
        break;
      }
    }
  } catch (e) {
    log(`slug: no se pudo comprobar (${e instanceof Error ? e.message : String(e)})`);
  }
  // Una ficha de glosario no es dueña de la consulta: es la definición corta del
  // mismo término. Bloquear por ella impedía crear «libro mayor» en Venezuela
  // tres días seguidos. Se crea el artículo y se enlaza la ficha desde el texto.
  if (ocupado && ocupado.tipo === 'glosario') {
    fichaGlosario = { url: ocupado.link, ...(ocupado.titulo ? { titulo: ocupado.titulo } : {}) };
    log(`ficha de glosario: ${ocupado.link} — no bloquea; se enlazará en el artículo`);
    ocupado = null;
  }
  if (ocupado) {
    log('');
    log(`SLUG OCUPADO: ${ocupado.link} («${ocupado.slug}»)`);
    log(`No se redacta una pieza nueva para «${elegida.c.query}»: la URL ya existe. Tokens: 0.`);
    // El tema no se reintenta mañana: consumirlo aquí evita repetir la consulta.
    quitarDeColaTemas(elegida.c.query);
    marcarTemaDescartado(elegida.c.query, `slug ocupado por ${ocupado.link}`, 7);
    if (!flag('dry-run')) {
      await avisar(
        [
          `🛑 ${marketId.toUpperCase()} · no se crea (slug ocupado)`,
          '',
          `Consulta: «${elegida.c.query}»`,
          `Ya existe: ${ocupado.link}`,
          '',
          `Se detuvo antes del brief: redactar para un slug ocupado no publica nada. Tokens: 0.`,
          `Para mejorarla: node scripts/ciclo.ts --market=${marketId} --forzar="${elegida.c.query}"`,
        ].join(String.fromCharCode(10)),
      );
    }
    saveState(STATE_PATH, state);
    process.exit(0);
  }
}

// ── 2.b-quater PRIORIDAD EDITORIAL: INTERVENIR, NO DUPLICAR ─────────────────
/**
 * Si el tema de la corrida es una prioridad que ya tiene URL, crear otra es
 * canibalizar sin demanda comprobada. Se detiene antes del brief, se consume el
 * tema y el aviso dice cuál es la URL que toca intervenir.
 *
 * Caso vivo: facturación electrónica de Venezuela. Ahrefs no reporta volumen para
 * las variantes exactas, y la pieza que cubre la SNAT/2026/00084 ya existe.
 */
if (decision.estado === 'CREATE_CANDIDATE') {
  const p = prioridadParaTema(prioridadesMercado, [
    elegida.c.query,
    decision.hipotesis?.problema,
    decision.hipotesis?.cambioMinimo,
  ]);
  if (p?.noCrear) {
    log('');
    log(`PRIORIDAD ${p.semaforo.toUpperCase()}: «${p.tema}»`);
    log(`No se crea una URL nueva: la que existe se interviene → ${p.url ?? 'sin URL'}`);
    log(`Validación de la fuente: ${p.validacion.estado}. Tokens: 0.`);
    quitarDeColaTemas(elegida.c.query);
    marcarTemaDescartado(elegida.c.query, 'prioridad editorial: la URL existe y se interviene');
    if (!flag('dry-run')) {
      await avisar(
        [
          `🛑 ${marketId.toUpperCase()} · no se crea (prioridad editorial)`,
          '',
          `Consulta: «${elegida.c.query}»`,
          `Tema: ${p.tema} · semáforo ${p.semaforo}`,
          `URL a intervenir: ${p.url ?? 'sin URL'}`,
          '',
          p.coberturaActual ?? '',
          p.validacion.estado === 'validada'
            ? 'Fuente validada: se puede intervenir con datos exactos.'
            : `Fuente ${p.validacion.estado}: ${p.validacion.motivo}`,
          '',
          'Se detuvo antes del brief para no abrir una URL que compita con la existente. Tokens: 0.',
        ].join(String.fromCharCode(10)),
      );
    }
    saveState(STATE_PATH, state);
    process.exit(0);
  }
}

// ── 2.b-sexies EL RADAR MANDA CUANDO TOCA INTERVENIR ────────────────────────
/**
 * El radar de Codex es la fuente de verdad sobre qué cambió en la norma. Si
 * señala una intervención, la corrida trabaja esa URL:
 *  - por delante de la consulta ganadora de Search Console;
 *  - aunque la página esté en maduración: la razón no es el CTR, es que cambió
 *    la norma y lo publicado dejó de ser exacto;
 *  - una sola vez: si la consulta ya se trabajó, no se repite.
 *
 * No se salta nada más. El artículo sigue pasando puertas, controles, fuente y
 * postflight, y mientras la prioridad siga «pendiente» no puede afirmar fechas
 * ni plazos.
 */
let decisionDelRadar = false;
if (!offline) {
  const yaTrabajada = (consulta: string): boolean => {
    const id = jobId(marketId, 'intervencion', consulta);
    return yaHechas.has(id) || agotadas.has(id);
  };
  const candidata = prioridadQueManda(prioridadesMercado, yaTrabajada);

  if (candidata?.url) {
    const consulta = candidata.consultas[0] ?? candidata.tema;
    const norma = candidata.novedad?.providencia ?? 'la norma vigente';
    decision = {
      estado: 'UPDATE_CANDIDATE',
      url: candidata.url,
      motivo: `prioridad del radar (${candidata.semaforo}): ${candidata.novedad?.materia ?? candidata.tema}`,
      hipotesis: {
        problema: candidata.coberturaActual ?? `la pieza no incorpora ${norma}`,
        consulta,
        cambioMinimo: `reescribir la pieza con ${norma}: ${(candidata.incorporar ?? []).join('; ')}`,
        porQue: 'el radar detectó un cambio normativo; no es una caída de CTR',
        noTocar: ['URL y slug de la entrada'],
        kpi: 'la pieza cubre la norma vigente y no afirma nada sin fuente',
        revisionDias: 45,
      },
    } as typeof decision;
    elegida = {
      ...elegida,
      c: {
        query: consulta,
        impressions: elegida?.c.impressions ?? 0,
        clicks: elegida?.c.clicks ?? 0,
        ctr: elegida?.c.ctr ?? 0,
        position: elegida?.c.position ?? 0,
      },
      best: candidata.url,
      decision: 'INTERVENCION',
      motivo: `prioridad del radar: ${candidata.tema}`,
    } as unknown as NonNullable<typeof elegida>;
    decisionDelRadar = true;
    log('');
    log(`RADAR ${candidata.semaforo.toUpperCase()}: ${candidata.tema} → ${candidata.url}`);
    log(`  se trabaja aunque venga de otra consulta o esté en maduración: cambió la norma`);
  } else if (candidata) {
    // El radar marcó «crear» y no mandó URL: es una obligación nueva que ninguna
    // pieza cubre. Antes se ignoraba (solo se miraba `candidata?.url`), así que el
    // radar podía pedir un artículo nuevo y el orquestador no lo escribía nunca.
    const consulta = candidata.consultas[0] ?? candidata.tema;
    const norma = candidata.novedad?.providencia ?? 'la norma vigente';
    decision = {
      estado: 'CREATE_CANDIDATE',
      motivo: `prioridad del radar (${candidata.semaforo}) sin URL: ${candidata.novedad?.materia ?? candidata.tema}`,
      hipotesis: {
        problema: candidata.coberturaActual ?? `ninguna pieza responde a «${consulta}»`,
        consulta,
        cambioMinimo: `crear un artículo que responda a «${consulta}» con ${norma}: ${(candidata.incorporar ?? []).join('; ')}`,
        porQue: `el radar detectó un cambio normativo sin cobertura: ${candidata.novedad?.materia ?? candidata.tema}`,
        noTocar: ['URL de las entradas existentes'],
        kpi: 'impresiones y clics de la URL nueva a 90 días',
        revisionDias: 90,
      },
    } as typeof decision;
    elegida = {
      ...elegida,
      c: {
        query: consulta,
        impressions: elegida?.c.impressions ?? 0,
        clicks: elegida?.c.clicks ?? 0,
        ctr: elegida?.c.ctr ?? 0,
        position: elegida?.c.position ?? 0,
      },
      best: undefined,
      decision: 'CREAR_CON_ACTIVO',
      motivo: `prioridad del radar: crear «${consulta}»`,
    } as unknown as NonNullable<typeof elegida>;
    decisionDelRadar = true;
    log('');
    log(`RADAR ${candidata.semaforo.toUpperCase()} · CREAR: ${candidata.tema}`);
    log(`  ninguna URL lo cubre: se escribe «${consulta}» con ${norma}`);
  }
}

// ── LA LEY CAMBIÓ Y YA TENEMOS LA PIEZA ─────────────────────────────────────
/**
 * El radar anota cada novedad normativa que ya tiene URL en el blog. Antes eso
 * solo se veía en el log; ahora la primera de la lista se convierte en el trabajo
 * del día: intervenir esa pieza con la norma como fuente y sin afirmar nada que
 * no se haya leído (`validación pendiente`).
 *
 * Es el caso intermedio que faltaba: no hay que crear nada, pero la pieza no puede
 * quedarse como estaba. Va antes que la selección por CTR porque el motivo es una
 * norma nueva, no una caída de rendimiento.
 */
if (!offline && (decision.estado === 'NO_ACTION' || decision.estado === 'NEEDS_DATA') && radar) {
  const revision = radar.revisiones.find((r) => {
    const id = jobId(marketId, 'intervencion', r.titulo);
    return !yaHechas.has(id) && !agotadas.has(id);
  });
  if (revision) {
    // La consulta de la página manda: la pieza ya existe y responde a eso. El
    // titular de la norma solo entra como motivo.
    const consulta = revision.consulta ?? revision.titulo.slice(0, 90);
    decision = {
      estado: 'UPDATE_CANDIDATE',
      url: revision.url,
      motivo: `la ley cambió y ya hay pieza: ${revision.titulo.slice(0, 100)} (${revision.fuente})`,
      hipotesis: {
        problema: `«${revision.titulo.slice(0, 120)}» es de ${revision.fuente}${revision.fecha ? ` (${revision.fecha})` : ''} y la pieza no consta actualizada`,
        consulta,
        cambioMinimo:
          `revisar si la pieza recoge lo que establece la norma y, si no, añadirlo con la fuente oficial. ` +
          'No se afirma número, fecha ni plazo que no se haya leído en el texto publicado',
        porQue: 'el radar detectó un cambio normativo sobre un tema ya cubierto',
        noTocar: ['URL y slug de la entrada', 'bloques protegidos'],
        kpi: 'la pieza cubre la norma vigente y no afirma nada sin fuente',
        revisionDias: 45,
      },
    } as typeof decision;
    elegida = {
      ...elegida,
      c: { ...elegida.c, query: consulta },
      best: revision.url,
      decision: 'INTERVENCION',
      motivo: `ley cubierta por revisar: ${revision.titulo.slice(0, 80)}`,
    } as unknown as NonNullable<typeof elegida>;
    decisionDelRadar = true;
    log('');
    log(`LEY CUBIERTA → REVISAR: ${revision.titulo.slice(0, 100)}`);
    log(`  ${revision.url.replace('https://blog.alegra.com', '')} · fuente ${revision.fuente}`);
  }
}

let efecto = efectoDe(decision);
// Una prioridad editorial entra al prompt solo cuando el tema de la corrida es el
// suyo. Así el redactor sabe qué cubrir y qué no puede afirmar mientras la fuente
// siga pendiente, sin arrastrar el encargo a artículos que no tienen que ver.
const prioridadActiva = prioridadParaTema(prioridadesMercado, [
  elegida.c.query,
  decision.url,
  decision.hipotesis?.problema,
  decision.hipotesis?.cambioMinimo,
]);
const bloquePrioridad = prioridadActiva ? bloquePrioridades(prioridadActiva, marketId) : '';
const controlesParaPrompt = [bloqueControlesMercado, bloquePrioridad].filter(Boolean).join('\n\n');
if (prioridadActiva) {
  log(
    `prioridad activa: ${prioridadActiva.tema} · ${prioridadActiva.accion} · validación ${prioridadActiva.validacion.estado}`,
  );
}
log('');
log(`ESTADO: ${efecto.estado}`);
log(`motivo: ${efecto.motivo}`);
if (efecto.puntuacion) {
  const d = Object.entries(efecto.puntuacion.desglose).map(([k, v]) => `${k}=${v}`).join(' ');
  const p = Object.entries(efecto.puntuacion.penalizaciones).map(([k, v]) => `${k}=${v}`).join(' ');
  log(`puntuación: ${efecto.puntuacion.total}/100 · ${d}${p ? ` · penalizaciones: ${p}` : ''}`);
}
if (efecto.url) log(`URL: ${efecto.url}`);
if (efecto.hipotesis) {
  log(`hipótesis: ${efecto.hipotesis.problema}`);
  log(`  cambio: ${efecto.hipotesis.cambioMinimo}`);
  log(`  KPI: ${efecto.hipotesis.kpi} · revisión ${efecto.hipotesis.revisionDias} días`);
}
log(`acción: ${efecto.accion}`);
log(`tokens estimados: ${efecto.tokensEstimados}`);

// ── 2.b-quinquies PLAN B: CREAR POR HUECO DE SEARCH CONSOLE ─────────────────
/**
 * Cuando la única URL candidata no pasa la etapa 1, la corrida terminaba. Con la
 * maduración de 45 días y el carril de creación atado al volumen de Ahrefs —que
 * en Panamá está apagado y en Venezuela no reporta—, un mercado podía pasar
 * semanas sin hacer nada mientras el propio aviso listaba huecos como «consultar
 * rfc» con 790 impresiones y ninguna URL nuestra en el top 15.
 *
 * Este plan B solo dispara cuando la intervención se cayó, exige impresiones
 * reales en Search Console y comprueba el slug antes de comprometer la corrida:
 * si el hueco ya tiene dueño, no se crea nada.
 */
async function planBCreacion(
  opciones: { minimoImpresiones?: number; desdePosicion?: number } = {},
): Promise<{
  decision: typeof decision;
  elegida: NonNullable<typeof elegida>;
  detalle: string;
} | null> {
  if (!wpCfg || offline) return null;
  // Los huecos se calculan sobre el dataset page+query del mercado, no sobre el de
  // consulta+país: ese último no trae la página, así que toda consulta parecía no
  // tener URL propia y los «huecos» de creación eran inventados.
  const filasGap = (pagina90.rows.length > 0 ? pagina90.rows : (gsc?.rows ?? [])) as never;
  const huecos = huecosDeContenido(filasGap, {
    minimoImpresiones: opciones.minimoImpresiones ?? 500,
    desdePosicion: opciones.desdePosicion ?? 15,
    top: 6,
  });
  for (const h of huecos) {
    const cruda = h.consulta.trim();
    // En Panamá se dice RUC y en Venezuela RIF: una consulta con el identificador
    // de otro país se traduce antes de existir un slug, o se descarta.
    const { consulta, ajeno } = corregirIdentificador(cruda, marketId);
    if (ajeno) {
      log(`  «${cruda}» se trabaja como «${consulta}» — ${explicarCorreccion(ajeno, marketId)}`);
    }
    if (!consulta || temaExcluido(consulta)) continue;
    if (prioridadParaTema(prioridadesMercado, [consulta])) continue;
    const base = consulta
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const variantes = [base, `que-es-${base}`, `como-${base}`, `guia-de-${base}`, `precio-de-${base}`];
    let ocupado: string | null = null;
    for (const v of variantes) {
      if (!v) continue;
      const existente = await buscarEntradaPorSlug(wpCfg, v, market.wpPostTypes);
      if (existente?.link) {
        ocupado = existente.link;
        break;
      }
    }
    if (ocupado) {
      log(`  hueco «${consulta}» descartado: ya tiene URL (${ocupado})`);
      continue;
    }
    return {
      decision: {
        estado: 'CREATE_CANDIDATE',
        motivo: `hueco de demanda: «${consulta}» con ${Math.round(h.impresiones).toLocaleString('es-MX')} impresiones y mejor posición ${h.mejorPosicion.toFixed(1)}, sin URL propia`,
        hipotesis: {
          problema: `ninguna pieza responde a «${consulta}»: la mejor posición es ${h.mejorPosicion.toFixed(1)} y no estamos en el top 15`,
          consulta,
          cambioMinimo: `crear un artículo que responda a «${consulta}» con la keyword en título, H1 y primer párrafo`,
          porQue: `${Math.round(h.impresiones).toLocaleString('es-MX')} impresiones en Search Console sin respuesta propia`,
          noTocar: ['URL de las entradas existentes'],
          kpi: 'impresiones y clics de la URL nueva a 90 días',
          revisionDias: 90,
        },
      } as typeof decision,
      elegida: {
        ...(elegida ?? ({} as NonNullable<typeof elegida>)),
        c: {
          query: consulta,
          impressions: Math.round(h.impresiones),
          clicks: elegida?.c.clicks ?? 0,
          ctr: elegida?.c.ctr ?? 0,
          position: h.mejorPosicion,
        },
        best: undefined,
        decision: 'CREAR_CON_ACTIVO',
        motivo: `hueco de demanda: ${Math.round(h.impresiones).toLocaleString('es-MX')} impresiones sin URL propia`,
      } as unknown as NonNullable<typeof elegida>,
      detalle: `crear «${consulta}» (${Math.round(h.impresiones).toLocaleString('es-MX')} impresiones, mejor posición ${h.mejorPosicion.toFixed(1)}, sin URL propia)`,
    };
  }
  return null;
};

/**
 * Piso de producción: ningún mercado cierra la corrida sin hacer nada.
 *
 * Primer peldaño: hueco claro (500 impresiones, fuera del top 15). Si no hay,
 * segundo peldaño: el mismo criterio de posición con menos demanda (250), porque
 * una consulta con 300 impresiones y sin URL propia también justifica una pieza.
 *
 * La posición NO se relaja. El 27-11 se probó a bajar el corte a la posición 8 y
 * el peldaño eligió «consultar rfc» —10.405 impresiones, posición 11,5—, una
 * consulta que ya atiende una URL publicada. El guard de dueño la paró, que es lo
 * correcto, pero el mercado se quedó otra vez en blanco. Donde ya aparecemos en
 * 11,5 no hay hueco: hay una página que se interviene.
 */
async function planBEnEscalera(): Promise<Awaited<ReturnType<typeof planBCreacion>>> {
  return (await planBCreacion()) ?? (await planBCreacion({ minimoImpresiones: 250, desdePosicion: 15 }));
}

// ── 2.c ETAPA 1 COMO FILTRO DE GASTO ────────────────────────────────────────
/**
 * Antes de gastar 15-25 mil tokens en una URL, la etapa 1 dice si esa URL
 * merece la pena. Si el veredicto es MANTENER o DESCARTAR, la corrida termina
 * aqui con cero tokens.
 *
 * Se consulta dirigido a la URL, no la tabla del mercado: con 25.000 filas una
 * pagina pequena se queda fuera del corte y la etapa 1 concluiria «demanda
 * nula» sobre un dato que no llego.
 */
if (decision.estado === 'UPDATE_CANDIDATE' && decision.url && wpCfg && !offline && !decisionDelRadar && !intervencionForzada) {
  try {
    const dirigida = new URL(decision.url).pathname.replace(/\/+$/, '');
    const slugVivo = dirigida.split('/').filter(Boolean).pop() ?? '';
    const { token: tokenE1 } = await getGscAccessToken(now);
    const previaE1 = windowEndingAt(reportingCutoff(new Date(window.start), 1), 28);
    const consultaE1 = (w: typeof window) =>
      querySearchAnalytics({
        accessToken: tokenE1,
        siteUrl: market.gscProperty,
        window: w,
        dimensions: ['page', 'query'],
        pageContains: dirigida,
        rowLimit: 2_000,
        maxRows: 5_000,
      });
    const [filaAct, filaPrev] = await Promise.all([consultaE1(window), consultaE1(previaE1)]);
    const vivo = await fetchLivePost(wpCfg, slugVivo, market.wpPostTypes);
    // El cambio mas reciente manda: publicada en 2023 y editada ayer sigue sin senal.
    const fechasVivas = [vivo?.publicado, vivo?.modified].filter((f): f is string => Boolean(f));
    const fechaViva = fechasVivas.sort().at(-1) ?? '';
    const diasViva = fechaViva ? Math.floor((now.getTime() - new Date(fechaViva).getTime()) / 86_400_000) : null;
    const ev1 = evidenciaDesdeFilas({
      market: marketId,
      url: decision.url,
      filasActuales: (filaAct.rows ?? []) as Array<Record<string, unknown>>,
      filasPrevias: (filaPrev.rows ?? []) as Array<Record<string, unknown>>,
      html: vivo?.content,
      diasPublicada: diasViva,
    });

    if (ev1.consultas.length === 0) {
      log('etapa 1: la URL no devuelve filas propias en Search Console — no se filtra');
    } else {
      const v1 = decidirEstrategia(ev1);
      log(`etapa 1: ${v1.decision}${v1.alcance ? ` (alcance ${v1.alcance})` : ''} · ${v1.prioridad} · ${v1.motivos[0] ?? ''}`);

      if (v1.decision === 'MANTENER' || v1.decision === 'DESCARTAR') {
        log('');
        log('Sin generación para esta URL: la etapa 1 no ve razón editorial para intervenir. Cero tokens.');
        // Plan B: si la intervención se cae, se busca un hueco de demanda real
        // antes de cerrar el día con las manos vacías.
        const planB = await planBEnEscalera();
        if (planB) {
          decision = planB.decision;
          elegida = planB.elegida as NonNullable<typeof elegida>;
          efecto = efectoDe(decision);
          log(`plan B: ${planB.detalle}`);
          log(`  decisión: ${efecto.estado} · ${efecto.motivo}`);
        } else {
          if (!flag('dry-run'))
            await avisar(
              [
                `⏸️ ${marketId.toUpperCase()} · ${v1.decision}`,
                '',
                decision.url,
                `Consulta: «${elegida.c.query}»`,
                ...v1.motivos.slice(0, 3).map((m) => `· ${m}`),
                '',
                'El selector la había marcado como candidata; la etapa 1 la descarta antes de gastar. Tokens: 0.',
                'No había hueco de demanda con la fuerza suficiente para crear contenido nuevo.',
              ].join(String.fromCharCode(10)),
            );
          saveState(STATE_PATH, state);
          process.exit(0);
        }
      }
    }
  } catch (e) {
    log(`etapa 1: no se pudo evaluar (${e instanceof Error ? e.message : String(e)}) — el ciclo continúa`);
  }
}

/**
 * Cuando no hay nada que intervenir, el aviso dice qué queda y POR QUÉ no se
 * tomó hoy. Antes se listaban las URLs del Pareto de 28 días como si fueran
 * trabajo disponible: las tres primeras estaban en maduración (editadas hacía
 * dos días) y el aviso parecía contradecir la decisión. Ahora cada línea lleva
 * el veredicto del mismo selector que decide, con su motivo.
 */
const sugerenciasParaManana = (): string[] => {
  const lineas: string[] = [];
  try {
    const evaluadas = perfiles
      .map((p) => ({ p, d: evaluarUrl(p, now, cfgSel, ultimaIntervencion), pot: potencialDePagina(p) }))
      .filter((x) => x.pot >= POTENCIAL_MINIMO && x.d.estado !== 'NO_ACTION')
      .sort((a, b) => b.pot - a.pot);
    for (const x of evaluadas.slice(0, 3)) {
      const slug = x.p.url.replace('https://blog.alegra.com', '').replace(/\/+$/, '');
      if (x.d.estado === 'UPDATE_CANDIDATE') {
        lineas.push(`· ${slug} — ${x.pot} clics/mes recuperables: lista para intervenir (no entró hoy por prioridad)`);
      } else {
        lineas.push(`· ${slug} — ${x.pot} clics/mes recuperables, pero ${x.d.motivo.slice(0, 150)}`);
      }
    }
    const huecos = huecosDeContenido((gsc?.rows ?? []) as never, { minimoImpresiones: 500, desdePosicion: 15, top: 2 });
    for (const h of huecos) {
      lineas.push(`· artículo nuevo posible: «${h.consulta}» (${h.impresiones.toLocaleString('es-MX')} impresiones y no estamos ni en el top 15)`);
    }
  } catch {
    /* la sugerencia nunca tumba un aviso */
  }
  return lineas.slice(0, 5);
};

if (flag('dry-run') || !efecto.puedeArticulo) {
  if (!efecto.puedeArticulo) {
    log('');
    log('Sin generación: el estado no autoriza brief ni artículo. Cero tokens consumidos.');
    const sugerencias = sugerenciasParaManana();
    await avisar(
      avisoSinAccion({
        mercado: marketId,
        motivo: efecto.motivo,
        url: efecto.url ?? null,
        consulta: elegida.c.query,
        embudo: elegida.decision,
        pendientes: sugerencias,
        novedades:
          radar && radar.aplicadas.length > 0
            ? radar.aplicadas.slice(0, 3).map((a) => `${a.url.replace('https://blog.alegra.com', '')} — ${a.dato} (${a.fuenteNombre})`)
            : radar?.activo && radar.revisadas > 0
              ? [
                  radar.candidatas > 0
                    ? `${radar.revisadas} titulares revisados, ${radar.candidatas} relacionados con el blog, ninguno deja mal un dato publicado.`
                    : `${radar.revisadas} titulares revisados; ninguno trata un tema que el blog cubra.`,
                ]
              : [],
        ...(calendario && calendario.avisos.length > 0 ? { temporada: calendario.avisos.slice(0, 4) } : {}),
        ...(prioridadesMercado.length > 0 ? { prioridades: prioridadesAlAviso(prioridadesMercado) } : {}),
        tokens: 0,
        tarea: `${marketId}::sin-accion`,
        cuando: new Date(),
        pipeline: `pipeline IE ${marketId.toUpperCase()}`,
      }),
    );
  }
  saveState(STATE_PATH, state);
  process.exit(0);
}

if (decision.estado === 'UPDATE_CANDIDATE' && decision.url) {
  elegida = { ...elegida, best: decision.url, motivo: decision.motivo };
}

// ── 3. TRABAJO Y ESTADO ─────────────────────────────────────────────────────
sep('3. Estado del trabajo');

// (el estado se cargó antes de priorizar, para calcular la mezcla editorial)
// El tipo de trabajo sale de la decisión FINAL. Con `elegida.decision` pasaba
// esto: el embudo decía CREAR, la evaluación de páginas cambiaba a UPDATE y el
// trabajo quedaba registrado como `pa::nuevo::cufe` publicando `ruc-panama`.
const kind = decision.estado === 'UPDATE_CANDIDATE' ? 'intervencion' : 'nuevo';
const base = createJob(marketId, kind, elegida.c.query, now);
const previo = state.jobs[base.id];

if (previo && isCompleted(previo.status) && !flag('repetir')) {
  log(`Ya existe y está ${previo.status}: ${previo.id}`);
  log('Se omite para no duplicar. Usa --repetir para forzar.');
  process.exit(0);
}
// Un fallo se reintenta; solo tras varios intentos se pide intervención humana.
if (previo && previo.status === 'fallido' && previo.attempts >= MAX_INTENTOS && !flag('repetir')) {
  // Antes esto salía en silencio y el mercado se quedaba sin trabajar todos los
  // días siguientes. Ahora se avisa con el trabajo y se dice qué hacer.
  log(`Falló ${previo.attempts} veces: ${previo.error ?? 'sin detalle'}`);
  log('No se reintenta automáticamente. Requiere intervención. Usa --repetir para forzar.');
  await avisar(
    [
      `⏸️ ${marketId.toUpperCase()} · sin trabajo: el tema ya falló ${previo.attempts} veces`,
      '',
      `Consulta: «${elegida.c.query}»`,
      ...(elegida.best ? [`URL: ${elegida.best}`] : []),
      '',
      `Último error: ${previo.error ?? 'sin detalle'}`,
      '',
      'Se aparta para que el mercado siga con el siguiente tema.',
      `Para reintentarlo: node scripts/ciclo.ts --market=${marketId} --repetir`,
    ].join(String.fromCharCode(10)),
  );
  process.exit(1);
}
if (previo && !isCompleted(previo.status)) {
  log(`reanudando desde el paso «${previo.step}» (estado anterior: ${previo.status}, intentos: ${previo.attempts})`);
} else if (!previo) {
  log(`nuevo trabajo: ${base.id}`);
}

let job: Job = previo
  ? touch(previo, previo.step, { status: 'en_curso', attempts: previo.attempts + 1 }, now)
  : touch(base, 'detectado', { status: 'en_curso', attempts: 1 }, now);
state.jobs[job.id] = job;
saveState(STATE_PATH, state);

// El hueco por novedad se consume al abrir el trabajo: no debe volver a proponerse
// mañana ni competir con el reintento de este mismo job (que ya tiene su id).
if (creacionNovedad) {
  try {
    consumirCreacion(join(ROOT, 'data', 'estado', 'novedades', `${marketId}.json`), creacionNovedad.consulta);
    log(`  novedad consumida: «${creacionNovedad.consulta}»`);
  } catch {
    /* si no se puede marcar, el job ya tiene su id y no se duplica */
  }
}
// Qué trabajo era: sin esto el aviso decía «falló en contenido» y no había
// forma de saber sobre qué consulta ni sobre qué URL.
// Un tema pedido a mano se saca de la cola al abrir su trabajo: el cron no lleva
// flags y sin esto se reintentaría todos los días.
quitarDeColaTemas(elegida.c.query);
const contextoDelTrabajo = (): string[] => {
  const lineas = [`Consulta: «${elegida?.c?.query ?? '—'}»`];
  const url = decision?.url ?? elegida?.best;
  if (url) lineas.push(`URL: ${url}`);
  lineas.push(`Decisión: ${String(decision?.estado ?? elegida?.decision ?? '—')}`);
  if (decision?.hipotesis) {
    lineas.push(`Hipótesis: ${decision.hipotesis.problema}`);
    lineas.push(`Cambio: ${decision.hipotesis.cambioMinimo}`);
  }
  return lineas;
};

/** El gateway rechazó la llamada por dinero, no por contenido.
 *  Un 429 de presupuesto o de cuota no dice nada del artículo: si se cuenta como
 *  intento, tres rechazos seguidos pausan un tema bueno (pasó con «diot 2026» el
 *  16-nov-2026: tres 429 y el tema quedó fuera del ciclo). */
const esBloqueoDeCuota = (mensaje: string): boolean =>
  /budget_exceeded|Budget has been exceeded|insufficient_quota|Current cost:/i.test(mensaje) ||
  /HTTP 429|rate limit|RateLimitError|Too Many Requests/i.test(mensaje);

const fallar = async (paso: string, err: Error, estado: Job['status'] = 'fallido'): Promise<never> => {
  // Presupuesto agotado: no se quema el intento del tema ni se marca como fallido.
  // El contador vuelve a donde estaba para que mañana el mismo tema entre solo,
  // sin necesidad de --repetir.
  if (esBloqueoDeCuota(err.message)) {
    pasoActual = `pausado en ${paso}: presupuesto del gateway agotado`;
    const intentosPrevios = Math.max(0, (job.attempts ?? 1) - 1);
    const j = touch(
      job,
      paso,
      {
        status: 'bloqueado_cuota',
        error: err.message,
        reason: 'presupuesto o cuota del gateway agotados',
        attempts: intentosPrevios,
      },
      new Date(),
    );
    state.jobs[j.id] = j;
    saveState(STATE_PATH, state);
    console.error(`\n⏸️  PAUSADO en «${paso}»: presupuesto del gateway agotado.`);
    console.error(`  No es un fallo del artículo: el intento NO se consume (queda en ${intentosPrevios}).`);
    // Un solo aviso por día: con el saldo a cero fallan los tres mercados y cada
    // corrida repetía el mismo mensaje cada media hora. Se avisa la primera vez y
    // el resto queda en el log.
    const selloCuota = join(ROOT, 'data', 'entrada', `cuota-agotada-${hoyIso()}.json`);
    if (existsSync(selloCuota)) {
      console.error('  cuota: ya se avisó hoy, no se repite el mensaje.');
      process.exit(1);
    }
    try {
      mkdirSync(join(ROOT, 'data', 'entrada'), { recursive: true });
      writeFileSync(selloCuota, JSON.stringify({ mercado: marketId, paso, cuando: new Date().toISOString() }), 'utf8');
    } catch {
      /* sin sello se avisa igual */
    }
    await avisar(
      [
        `⏸️ ${marketId.toUpperCase()} · pausado: presupuesto del gateway agotado`,
        '',
        ...contextoDelTrabajo(),
        '',
        err.message,
        '',
        'No es un fallo del artículo: el intento no se consume y el tema vuelve solo en la próxima corrida.',
        'Nada se escribió en WordPress. Revisar saldo de LiteLLM (equipo Growth) antes de relanzar.',
      ].join('\n'),
    );
    process.exit(2);
  }
  pasoActual = `falló en ${paso}: ${err.message}`;
  const j = touch(job, paso, { status: estado, error: err.message, reason: 'tarea no completada' }, new Date());
  state.jobs[j.id] = j;
  saveState(STATE_PATH, state);
  console.error(`\n✖ FALLÓ en «${paso}»: ${err.message}`);
  console.error(`  estado registrado: ${estado} · el trabajo NO cuenta como terminado`);
  await avisar([
    `✖ ${marketId.toUpperCase()} · falló en «${paso}»`,
    '',
    ...contextoDelTrabajo(),
    '',
    err.message,
    '',
    'Nada se escribió en WordPress.',
    ...(propuestaLeadAviso ? ['', 'Lead magnet propuesto para este tema:', propuestaLeadAviso, '(se construye aparte; no se menciona en el artículo)'] : []),
    '',
    `Para reintentar: node scripts/ciclo.ts --market=${marketId} --repetir`,
  ].join('\n'));
  process.exit(1);
};

// ── 4. INVESTIGACIÓN OFICIAL ────────────────────────────────────────────────
sep('4. Fuentes oficiales');
let sinFuente = false;
const research = offline
  ? {
      ok: fx!.official.length > 0,
      sources: fx!.official as never[],
      verified: fx!.official as never[],
      limits: ['fuente verificada en la corrida real; no se volvió a comprobar en modo offline'],
    }
  : await researchOfficial(join(ROOT, 'config', 'official-sources'), marketId, elegida.c.query);

// La novedad que abrió el tema entra como fuente obligatoria: el artículo no se
// escribe «de memoria», cita el documento que lo motivó. Se marca no verificable
// cuando el portal bloquea la comprobación automática (SENIAT).
if (creacionNovedad) {
  const fuenteNovedad = {
    id: `novedad-${normalizarUrl(creacionNovedad.fuente).slice(-24)}`,
    title: creacionNovedad.titulo,
    institution: creacionNovedad.fuenteNombre,
    url: creacionNovedad.fuente,
    covers: [creacionNovedad.consulta],
    ...(creacionNovedad.fechaNovedad ? { publishedAt: creacionNovedad.fechaNovedad } : {}),
    noVerificable: true,
  };
  research.sources.unshift(fuenteNovedad as never);
  research.verified.unshift(fuenteNovedad as never);
  research.ok = true;
  log(`  fuente de la novedad: ${creacionNovedad.fuenteNombre} — ${creacionNovedad.fuente}`);
}
if (!research.ok) {
  // El catálogo del mercado no trata el tema. En una guía de concepto o de
  // sector eso no impide escribir: el artículo sale marcado, sin cifras ni
  // fechas exactas. En un tema fiscal, de plazos, de trámite o de cálculo sí:
  // sin autoridad que citar no se publica, y se dice ANTES de gastar tokens.
  const tipoInvestigacion = clasificarTipoEditorial([elegida.c.query]);
  const citaEsOpcional = tipoInvestigacion === 'CONCEPT_GUIDE' || tipoInvestigacion === 'SECTOR_GUIDE';
  // Una INTERVENCIÓN no necesita fuente nueva: la página ya existe y en alcance
  // MINIMAL ni siquiera se reescribe el cuerpo. Cortar ahí mataba el trabajo
  // entero por un requisito que solo tiene sentido al abrir una URL nueva.
  const esCreacion = decision.estado === 'CREATE_CANDIDATE';
  if (research.sinCoberturaTematica && (!esCreacion || citaEsOpcional)) {
    log(`AVISO: ${research.error}`);
    log(
      esCreacion
        ? 'se escribe sin cita oficial: sin cifras ni fechas exactas; queda pendiente añadir la fuente al catálogo'
        : 'la intervención sigue sin cita nueva: la página ya existe y su fuente actual se conserva',
    );
    sinFuente = true;
  } else if (research.sinCoberturaTematica) {
    await fallar(
      'investigacion',
      new Error(
        `${research.error}. Un tema de este tipo exige fuente oficial: añade la entrada a config/official-sources/${marketId}.json antes de reintentar.`,
      ),
      'necesita_datos',
    );
  } else if (market.sourcePolicy === 'con-aviso') {
    // El portal oficial es inalcanzable desde el servidor. No se simula la
    // verificación: el artículo se produce marcado y la limitación viaja con él.
    log(`AVISO: sin fuente oficial verificable — ${research.error}`);
    log('el artículo se producirá marcado como «fuente no verificada»');
    sinFuente = true;
  } else {
    await fallar('investigacion', new Error(research.error ?? 'sin fuentes verificables'), 'necesita_datos');
  }
}
// Dominios que la puerta acepta como fuente oficial: los que el catálogo ya
// declaró para este mercado. La regla del dominio público del país
// (gob.mx, gob.pa, gob.ve…) vive en completitud.ts y se aplica siempre.
const dominiosOficiales = [
  ...new Set(
    // Todo el catálogo del mercado, no solo las fuentes elegidas para esta
    // consulta: el catálogo ES la lista de autoridades. Con solo las elegidas,
    // citar CINIF o Infonavit (dominios .org.mx) fallaba la puerta cuando la
    // candidata del día era otra.
    [...loadCatalog(join(ROOT, 'config', 'official-sources'), marketId), ...research.sources, ...research.verified]
      .map((s) => {
        try {
          return new URL(s.url).hostname.toLowerCase().replace(/^www\./, '');
        } catch {
          return '';
        }
      })
      .filter(Boolean),
  ),
];
log(`verificadas: ${research.verified.length}`);
for (const s of research.verified) log(`  ${s.verifiedHttp} · ${s.institution} — ${s.title}`);

job = touch(job, 'investigado', {
  status: 'en_curso',
  sources: research.verified.map((s) => ({ url: s.url, what: `${s.institution} — ${s.title}`, consultedAt: s.verifiedAt ?? '' })),
  evidence: { ...(job.evidence ?? {}), fuentesOficiales: research.verified.length, sinFuenteVerificada: sinFuente },
}, new Date());
state.jobs[job.id] = job;
saveState(STATE_PATH, state);

// ── 5. BRIEF ────────────────────────────────────────────────────────────────
sep('5. Brief');

// El techo se comprueba ANTES de la primera llamada de pago. Antes vivía en la
// sección 6 y el brief ya se había pagado con el presupuesto agotado.
// Techo POR MERCADO: uno compartido deja que el primero que corre se coma el
// presupuesto de los demás (6-nov: MX gastó 47.736 en un artículo fallido y PA se
// quedó sin brief). Subido a 120.000 el 26-11: un solo artículo de Panamá costó
// 63.182 y dejó a Venezuela sin margen para reintentar la prioridad roja.
const TECHO_DIA = Number(process.env.EDITORIAL_TOKENS_DIA ?? 120000);
const ARCH_TOKENS = archivoTokens(ROOT, marketId);
const hoy = hoyIso();
const gastadoHoy = leerGastado(ARCH_TOKENS, hoy);
if (!offline && gastadoHoy >= TECHO_DIA) {
  await fallar('brief', new Error(`techo de tokens del día alcanzado en ${marketId.toUpperCase()} (${gastadoHoy} de ${TECHO_DIA}). Se reanuda mañana; se sube con EDITORIAL_TOKENS_DIA.`));
}
log(`  presupuesto de hoy (${marketId.toUpperCase()}): ${gastadoHoy} de ${TECHO_DIA} tokens`);

// Se anota lo gastado en cuanto se gasta, no al final: una corrida que muere en
// la validación después de tres intentos gasta ~40.000 tokens y antes no
// contaba ninguno, así que el techo diario se podía rebasar sin que se viera.
const acumularTokens = (tokens: number): void => {
  sumarGastado(ARCH_TOKENS, hoy, tokens);
};

// El radar de novedades gasta unas pocas llamadas cortas ANTES de elegir; se
// anotan aquí porque el contador se define en este punto del ciclo.
if (radar && radar.uso.entrada + radar.uso.salida > 0) {
  acumularTokens(radar.uso.entrada + radar.uso.salida);
  log(`  novedades: ${radar.uso.llamadas} llamada(s) al modelo · ${radar.uso.entrada + radar.uso.salida} tokens`);
}

const baseUrl = `https://${market.host}${market.basePath.replace(/\/+$/, '')}/`;

const alerta = {
  kind: elegida.decision === 'INTERVENCION' ? 'CTR_COLLAPSE' : 'THIN_TRACTION',
  marketId,
  // Sin barra entre basePath y slug la URL salía pegada (/panamafactura-...).
  url: restauracion?.url ?? elegida.best ?? `${baseUrl}${elegida.c.query.replace(/\s+/g, '-')}/`,
  current: { clicks: elegida.c.clicks, impressions: elegida.c.impressions, ctr: elegida.c.ctr, position: elegida.c.position ?? 0 },
  previous: null,
  severity: 'AMARILLO',
  detector: 'ciclo',
  // La consulta viaja SIEMPRE, no solo cuando Ahrefs da volumen: en Panamá y
  // Venezuela el volumen está apagado, el brief no veía la consulta y el modelo
  // escribía sobre el tema que le sugerían los datos (27-11: se pidió «consultar
  // rfc» y salió un artículo de salario mínimo).
  signals: { impressions: elegida.c.impressions, query: elegida.c.query },
  evidence: [],
  score: {
    band: 'MEDIA', score: 50, scoreRaw: 50, maxPossible: 100, coverage: 0.5,
    criteria: {}, missingCriteria: [], penalties: [], confidence: 0.5,
  },
  action: elegida.decision === 'INTERVENIR' ? 'INTERVENIR' : 'CREAR_CON_ACTIVO',
  ...(elegida.volumen !== null ? { demand: { volume: elegida.volumen, primaryQuery: elegida.c.query, source: 'AHREFS' } } : {}),
} as unknown as ScoredAlert;

let briefMd: string;
let briefConfianza: number | null = null;
let briefReutilizado = false;
// El brief estructurado viaja al redactor y al evaluador: es el contrato de
// estructura (H2/H3) y la lista de enlaces con su texto ancla.
let briefObj: Brief | null = null;
// Una comparativa se detecta una vez: la usan el brief (qué productos), el
// redactor y la matriz de completitud.
const esComparativa = esTemaComparativo(`${elegida.c.query} ${elegida.best ?? ''}`);
// URLs internas que el brief puede elegir: solo las reales del inventario.
const candidatosInternos = inventario.filter((i) => i.url !== alerta.url).slice(0, 8).map((i) => ({ url: i.url, title: i.title }));
if (sinFuente) {
  // Sin fuente no se prohíbe escribir: se prohíbe inventar cifras.
  log('el brief llevará la limitación de fuentes para que el redactor no invente datos');
}

// El brief es la llamada más cara antes del artículo y no cambia dentro del
// día: si la corrida anterior murió después (artículo, validación, publicación),
// se reutiliza en vez de volver a pagarla. Solo sirve para la MISMA consulta y
// la MISMA URL: uno de «contalink» usado en «constancia fiscal» es peor que
// ninguno.
/**
 * ¿El esqueleto responde a la consulta objetivo? (60 % de sus palabras
 * significativas). Se usa para validar el brief recién generado y también el que
 * viene de la caché: un brief guardado que habla de otro tema es peor que
 * ninguno, porque gasta tres intentos de artículo.
 */
const cubreConsulta = (texto: string, consulta: string): boolean => {
  const palabras = (s: string): string[] =>
    norm(s)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3);
  const objetivo = palabras(consulta);
  if (objetivo.length === 0) return true;
  const hay = new Set(palabras(texto));
  return objetivo.filter((w) => hay.has(w)).length / objetivo.length >= 0.6;
};
const esqueletoCoherente = (brief?: unknown): boolean => {
  const outline = (brief as Brief | undefined)?.outline;
  if (!outline || outline.length === 0) return false;
  return outline.some((h) => cubreConsulta(h.h2, elegida.c.query));
};

const archivoBrief = rutaBriefCache(join(ROOT, 'data', 'estado', 'briefs'), job.id);
const briefGuardado = leerBriefReutilizable(archivoBrief, { query: elegida.c.query, url: alerta.url });

if (offline) {
  briefMd = fx!.briefMarkdown;
  log('brief: reproducido desde el artefacto guardado (no se llamó al modelo)');
} else if (briefGuardado && esqueletoCoherente(briefGuardado.brief)) {
  briefMd = briefGuardado.briefMd;
  briefConfianza = briefGuardado.confianza;
  briefReutilizado = true;
  briefObj = (briefGuardado.brief as Brief | undefined) ?? null;
  if (!briefObj) log('  aviso: el brief reutilizado no trae el esqueleto guardado (versión anterior); el artículo no tendrá contrato de estructura');
  log(`brief reutilizado del intento anterior (${new Date(briefGuardado.at).toISOString().slice(0, 16).replace('T', ' ')}) · 0 tokens`);
} else {
  if (briefGuardado) {
    log(`  el brief guardado no responde a «${elegida.c.query}»: se descarta y se genera uno nuevo`);
  }
  // Secundarias que el brief debe repartir entre secciones: las consultas que la
  // URL ya recibe en Search Console, sin la dueña ni la marca. Se asignan en el
  // brief para que no acaben repartidas por todo el artículo.
  const secundariasDelBrief = [
    ...new Set(
      (perfilesObjetivo[0]?.consultas ?? [])
        .filter((c) => c.query.toLowerCase() !== elegida.c.query.toLowerCase())
        .filter((c) => !/alegra/i.test(c.query))
        .filter((c) => c.impressions >= 30)
        .sort((a, b) => b.impressions - a.impressions)
        .map((c) => c.query),
    ),
  ].slice(0, 4);

  const brief = await generateBrief(cfgLlm, alerta, market, undefined, {
    urlsInternas: candidatosInternos,
    comparativa: esComparativa,
    ...(market.terminologia ? { terminologia: market.terminologia } : {}),
    ...(secundariasDelBrief.length > 0 ? { secundarias: secundariasDelBrief } : {}),
    ...(controlesParaPrompt ? { controles: controlesParaPrompt } : {}),
  });
if (brief.llm?.usage) {
  const u = brief.llm.usage;
  log(`  brief: ${u.promptTokens ?? 0}+${u.completionTokens ?? 0} tokens${u.reasoningTokens ? ` (razonamiento ${u.reasoningTokens})` : ''}`);
  // Se anota en el acto: si el artículo falla después, este gasto ya está contado.
  acumularTokens((u.promptTokens ?? 0) + (u.completionTokens ?? 0));
}
  if (!brief.ok || !brief.brief) await fallar('brief', new Error(brief.error ?? 'brief inválido'));

  // ── EL ESQUELETO TIENE QUE RESPONDER A LA CONSULTA ─────────────────────────
  /**
   * Un brief que no nombra la consulta objetivo manda al redactor a escribir
   * sobre otro tema, y entonces lo tumban las puertas: tres intentos de artículo
   * contra un brief equivocado (27-11, Panamá: se pidió «consultar rfc» y el
   * esqueleto hablaba de salario mínimo).
   *
   * Se rehace UNA vez, con la consulta como corrección obligatoria. Si la segunda
   * tampoco la cubre, se sigue con el original: insistir más es gastar sin
   * cambiar nada.
   */
  let b = brief.brief!;
  if (!b.outline.some((o) => cubreConsulta(o.h2, elegida.c.query))) {
    log(`  el esqueleto no responde a «${elegida.c.query}»: se rehace el brief una vez`);
    const segundo = await generateBrief(cfgLlm, alerta, market, undefined, {
      urlsInternas: candidatosInternos,
      comparativa: esComparativa,
      ...(market.terminologia ? { terminologia: market.terminologia } : {}),
      ...(secundariasDelBrief.length > 0 ? { secundarias: secundariasDelBrief } : {}),
      ...(controlesParaPrompt ? { controles: controlesParaPrompt } : {}),
      enfasis: `el esqueleto anterior no respondía a «${elegida.c.query}». La primera sección tiene que responderla con esas palabras en su encabezado; el resto cuelga de ella.`,
    });
    if (segundo.llm?.usage) {
      const u = segundo.llm.usage;
      acumularTokens((u.promptTokens ?? 0) + (u.completionTokens ?? 0));
    }
    if (segundo.ok && segundo.brief?.outline.some((o) => cubreConsulta(o.h2, elegida.c.query))) {
      b = segundo.brief;
      log(`  brief rehecho: «${b.outline[0]?.h2 ?? ''}»`);
    } else {
      log('  el segundo brief tampoco nombra la consulta: se sigue con el primero');
    }
  }
  briefConfianza = b.confidence;
  briefMd = [
  `# Brief — ${elegida.c.query}`,
  '',
  `**Intención:** ${b.intent}`,
  `**Temporalidad:** ${b.temporality}`,
  `**Commodity:** ${b.commodityAssessment}`,
  `**Tipo recomendado:** ${b.recommendedType} · confianza ${Math.round(b.confidence * 100)}%`,
  '',
  '## Causas (cada una con su evidencia)',
  ...b.causes.map((c) => `- ${c.claim} _(evidencia: ${c.evidenceIds.join(', ')})_`),
  '',
  '## Estructura propuesta',
  ...b.outline.map((h) => `- **${h.h2}** — ${h.purpose}`),
  '',
  '## Preguntas a responder',
  ...b.faqs.map((f) => `- ${f}`),
  '',
  `**Activo diferencial:** ${b.leadMagnet ?? '(sin propuesta)'}`,
  '',
  '## Riesgos',
  ...b.risks.map((r) => `- ${r}`),
  '',
  '## Datos que faltan',
  ...b.missingData.map((m) => `- ${m}`),
].join('\n');
  // Se guarda SIN la limitación de fuentes: esa se añade en cada corrida según
  // lo que respondieron los portales ese día.
  briefObj = b;
  for (const a of brief.avisos ?? []) log(`  aviso del brief: ${a}`);
  guardarBrief(archivoBrief, { query: elegida.c.query, url: alerta.url, briefMd, confianza: b.confidence, brief: b });
  log(`brief listo · ${b.causes.length} causas · ${b.outline.length} secciones · confianza ${Math.round(b.confidence * 100)}%`);
}

if (sinFuente) {
  briefMd += [
    '',
    '## Limitación de fuentes (obligatorio respetar)',
    '',
    'En esta corrida no se pudo verificar ninguna fuente oficial. Por lo tanto:',
    '- No escribas cifras, tasas, montos ni fechas exactas que no provengan de la SERP o del contenido ya publicado que se te dio.',
    '- Explica el marco general y qué debe revisar el empresario, sin inventar el dato.',
    '- Donde el tema exija una cifra, escribe que debe confirmarse en el portal oficial y nombra el organismo.',
  ].join('\n');
}

job = touch(job, 'brief', { status: 'en_curso', result: { briefConfianza, reproducido: offline, briefReutilizado } }, new Date());
state.jobs[job.id] = job;
saveState(STATE_PATH, state);

// ── 6. CONTENIDO ────────────────────────────────────────────────────────────
sep('6. Artículo HTML');

// Herramienta real del mercado: si existe una que encaje, el CTA va ahí y no a
// una página genérica. Si no existe, el artículo no la promete y se emite una
// alerta para construirla en Claude.
const herramienta = pickTool(catalogo, [elegida.c.query, ...(elegida.c.query.split(' '))]);

// El brief ya propone un «activo diferencial». Aquí se guarda como backlog para
// construirlo y sale en el aviso. No se escribe en el artículo mientras no exista
// en config/tools (regla del redactor).
//
// Dos fuentes, un mismo destino: lo que propone el brief y —si el brief no
// propuso nada— una llamada corta y determinista (`proponerHerramienta`, 300
// tokens, `level:'none'`). Sin ese respaldo, un brief que devuelve `null` dejaba
// la mezcla del 20 % sin cumplir y el backlog vacío sin que nada fallara.
let propuestaLead: string | null = null;
const tipoDeHerramienta = (texto: string): string =>
  /calculador|simulador/i.test(texto)
    ? 'calculadora'
    : /plantilla|excel|word/i.test(texto)
      ? 'plantilla'
      : /checklist|lista/i.test(texto)
        ? 'checklist'
        : /verificador|verifica/i.test(texto)
          ? 'verificador'
          : 'guia';
/** Guarda la propuesta, la deja para el aviso y devuelve su línea. */
const anotarPropuesta = (
  texto: string,
  extras: { nombre?: string; entradas?: string; salida?: string } = {},
): string => {
  const limpio = texto.trim();
  // El nombre sale de lo que va antes de los dos puntos: la descripción completa
  // como nombre daba propuestas ilegibles («Calculadora de costo de planilla PA:
  // recibe como parámetro la tabla oficial vige…»).
  const nombre =
    (extras.nombre ?? (limpio.split(/[:.—–]/)[0] ?? limpio))
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 70) || limpio.slice(0, 70);
  const { guardada, repetida } = guardarPropuesta(ROOT, marketId, {
    nombre,
    tipo: tipoDeHerramienta(limpio),
    resuelve: limpio,
    ...(extras.entradas ? { entradas: extras.entradas } : {}),
    ...(extras.salida ? { salida: extras.salida } : {}),
    consulta: elegida.c.query,
  });
  propuestaLead = lineaPropuesta(guardada);
  propuestaLeadAviso = `${guardada.tipo.toUpperCase()}: «${guardada.nombre}» — ${guardada.resuelve}`;
  log(`  lead magnet propuesto: ${guardada.nombre}${repetida ? ` (pedido ${guardada.veces} veces)` : ''}`);
  return propuestaLead;
};

if (!herramienta && briefObj?.leadMagnet) {
  anotarPropuesta(briefObj.leadMagnet);
} else if (!herramienta && !offline && briefObj) {
  const prop = await proponerHerramienta(cfgLlm, {
    titulo: elegida.c.query,
    consulta: elegida.c.query,
    mercado: marketId,
    extracto: briefObj.outline?.[0]?.h2 ?? '',
  });
  if (prop.usage) acumularTokens((prop.usage.promptTokens ?? 0) + (prop.usage.completionTokens ?? 0));
  if (prop.ok) {
    anotarPropuesta(prop.resuelve || prop.nombre, {
      nombre: prop.nombre,
      ...(prop.entradas ? { entradas: prop.entradas } : {}),
      ...(prop.salida ? { salida: prop.salida } : {}),
    });
  } else {
    log('  lead magnet: el brief no propuso ninguno y la llamada de respaldo no devolvió una herramienta útil');
  }
}

// ── Comparativas: fichas de producto con URL real ───────────────────────────
// El gate de COMPARISON exige enlaces a las páginas de los productos comparados.
// El modelo tiene prohibido inventar URLs externas, así que no puede cumplirlo
// por sí solo (falló tres intentos seguidos). Las URLs salen del SERP que ya se
// paga y se cachea 24 h, más el sitio del producto propio en el mercado.
const enlacesProductos: Array<{ url: string; title: string }> = [];
if (esComparativa && !offline) {
  const hostDe = (u: string): string => {
    try {
      return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      return '';
    }
  };
  const NO_SON_PRODUCTO =
    /^(blog\.alegra\.com|sat\.gob\.mx|dof\.gob\.mx|dgi\.mef\.gob\.pa|mef\.gob\.pa|gacetaoficial\.gob\.pa|seniat\.gob\.ve|bcv\.org\.ve|imprenta\.gob\.ve|facebook\.com|instagram\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com|wikipedia\.org)$/i;
  const marca = (h: string): string => {
    const base = h.split('.')[0] ?? h;
    return base.charAt(0).toUpperCase() + base.slice(1);
  };
  const vistos = new Set<string>();
  const serp = await serpDe(elegida.c.query);
  for (const item of serp.items) {
    const h = hostDe(item.url);
    if (h === '' || NO_SON_PRODUCTO.test(h) || vistos.has(h)) continue;
    vistos.add(h);
    enlacesProductos.push({ url: item.url, title: `${marca(h)} — sitio oficial` });
    if (enlacesProductos.length >= 3) break;
  }
  // El producto propio se compara siempre; si el tema no va de Alegra y el SERP
  // ya dio dos competidores, no se mete con calzador.
  const casa = `https://www.alegra.com${market.basePath.replace(/\/+$/, '')}/contabilidad/`;
  const mencionaAlegra = /alegra/i.test(`${elegida.c.query} ${alerta.url}`);
  if (!vistos.has(hostDe(casa)) && (mencionaAlegra || enlacesProductos.length < 2)) {
    enlacesProductos.unshift({ url: casa, title: `Alegra — software de facturación en ${NOMBRE_PAIS[marketId] ?? marketId.toUpperCase()}` });
  }
  log(`comparativa: ${enlacesProductos.length} ficha(s) de producto con URL real (SERP ${serp.origen})`);
  for (const e of enlacesProductos) log(`  ${e.url}`);
}

const draftReq = {
  market,
  alert: alerta,
  briefMarkdown: briefMd,
  ...(controlesParaPrompt ? { controles: controlesParaPrompt } : {}),
  ...(fichaGlosario ? { fichaGlosario } : {}),
  ...(market.terminologia ? { terminologia: market.terminologia } : {}),
  ...(enlacesProductos.length > 0 ? { enlacesProductos } : {}),
  // El esqueleto del brief es el contrato de estructura del artículo.
  // El esqueleto del brief es el contrato de estructura del artículo. Va con sus
  // `keywords` porque son las mismas que la puerta exige después: una sola
  // fuente para redactor y validador.
  ...(briefObj && briefObj.outline.length > 0
    ? { outline: briefObj.outline.map((o) => ({ h2: o.h2, h3: o.h3, keywords: o.keywords })) }
    : {}),
  // Los enlaces que eligió el brief van primero (con su texto ancla ya pensado);
  // el resto completa hasta cinco, que bastan para el mínimo y ahorran contexto
  // en cada intento: el prompt se paga en todas las llamadas.
  internalUrls: [
    ...(briefObj?.interlinks ?? []).map((l) => ({ url: l.url, title: l.anchor })),
    ...inventario.filter((i) => i.url !== alerta.url).map((i) => ({ url: i.url, title: i.title })),
  ]
    .filter((v, i, all) => all.findIndex((x) => x.url === v.url) === i)
    .slice(0, 5),
  // Sin fuente verificada no hay cita que dar: el artículo se produce igual,
  // marcado, y el brief ya prohíbe cifras exactas.
  ...(research.verified[0]
    ? { officialSource: { url: research.verified[0].url, title: research.verified[0].title } }
    : {}),
  officialSourceNames: market.officialSources,
  // Sin herramienta verificada no hay activo que ofrecer: se omite el botón en
  // vez de mandar a una página genérica de herramientas que puede no existir.
  // La alerta de construcción ya quedó escrita para el equipo.
  ...(herramienta ? { leadMagnetUrl: herramienta.url, leadMagnetTitle: herramienta.name } : {}),
};

// En modo sin coste el modelo se sustituye por la respuesta grabada, pero el
// resto del camino (prompt, parseo, render, validación y reintentos) es el real.
let planTexto: string | undefined;
let planActual: PlanEdicion | undefined;
let snapAntes: ReturnType<typeof crearSnapshot> | undefined;
if (!offline && wpCfg && decision.estado === 'UPDATE_CANDIDATE' && decision.url) {
  const slugObjetivo = new URL(decision.url).pathname.split('/').filter(Boolean).pop() ?? '';
  const liveAntes = await fetchLivePost(wpCfg, slugObjetivo, market.wpPostTypes);
  if (liveAntes?.content) {
    snapAntes = crearSnapshot({
      postId: liveAntes.id,
      url: liveAntes.link ?? decision.url,
      slug: slugObjetivo,
      title: liveAntes.title ?? '',
      modifiedGmt: liveAntes.modified ?? '',
      html: liveAntes.content,
    });
    const plan = construirPlanEdicion({
      activos: snapAntes.activos,
      brechas: [...(efecto.hipotesis ? [efecto.hipotesis.problema, efecto.hipotesis.cambioMinimo] : [])],
    });
    planActual = plan;
    planTexto = instruccionesPlan(plan, snapAntes.activos);
    log(`plan de edición: ${plan.preserveExactly.length} protegido(s) · ${plan.preserveFunctionally.length} preservable(s) · ${plan.addBlocks.length} a añadir`);
  } else {
    await fallar('contenido', new Error('no se pudo leer la entrada viva: sin BEFORE no hay plan de edición'));
  }
}

// ── Alcance: la hipótesis decide cuánto se toca ────────────────────────────
const cambioMinimo = efecto.hipotesis?.cambioMinimo ?? '';
// Un artículo nuevo no tiene alcance de edición: antes se etiquetaba «SECTION»
// porque el texto de la acción empieza por «crear…» y confundía el log.
const alcance = kind === 'nuevo' ? 'NUEVO' : alcanceDeIntervencion(cambioMinimo);
log(`alcance: ${alcance}${cambioMinimo ? ` · ${cambioMinimo}` : ' · sin cambio declarado'}`);

// MINIMAL = solo el fragmento que se ve en Google (título y meta). Reescribir el
// cuerpo cambia tablas y listas que el plan pedía conservar; el gate de
// preservación lo bloquea y el artículo se pagó para nada (5-nov: 110/100 de
// SEO, 5 bloques protegidos fuera del plan, cero escrituras).
if (alcance === 'MINIMAL' && !offline && wpCfg && snapAntes) {
  // Título y meta es una tarea corta: el alias rápido la hace igual de bien y
  // razona mucho menos que el del artículo. El techo holgado va dentro.
  const cfgTitulos: LlmConfig = {
    ...cfgArticulo,
    alias: process.env.EDITORIAL_MODEL_ALIAS_TITULOS ?? process.env.EDITORIAL_MODEL_ALIAS_REPARACION ?? 'alegra-fast',
  };
  const titulos = await generateTitleMeta(cfgTitulos, {
    consulta: elegida.c.query,
    tituloActual: snapAntes.title,
    mercado: NOMBRE_PAIS[marketId] ?? marketId.toUpperCase(),
    fragmento: snapAntes.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
  });
  if (titulos.llm?.usage) {
    const u = titulos.llm.usage;
    log(`  título y meta: ${u.promptTokens ?? 0}+${u.completionTokens ?? 0} tokens en ${titulos.intentos} intento(s)`);
    acumularTokens((u.promptTokens ?? 0) + (u.completionTokens ?? 0));
  }
  if (!titulos.ok) {
    await fallar('contenido', new Error(`no se pudo generar un título y una meta válidos: ${titulos.error}`));
  }
  const tituloNuevo = titulos.title!;
  const metaNueva = titulos.metaDescription!;

  // El cuerpo NO se toca: se publica el mismo HTML que está vivo. El postflight
  // compara antes y después y, al ser idéntico, no hay activo que se pueda perder.
  const violacionesPlan = planActual ? validarPlanCumplido(planActual, snapAntes.activos, snapAntes.activos) : [];
  if (violacionesPlan.length > 0) await fallar('publicación', new Error(violacionesPlan.map((v) => `${v.codigo}: ${v.detalle}`).join(' | ')));

  // Aquí NO se escribe HTML: no hay integridad que proteger. Si el HTML vivo
  // trae etiquetas desbalanceadas se avisa, pero no bloquea un cambio de título
  // y meta (bloquearlo dejaría esa URL sin intervenir para siempre, y el cuerpo
  // no es esta intervención quien lo rompe).
  const integridadViva = revisarHtml(snapAntes.html);
  if (!integridadViva.ok) {
    log(`  aviso: el HTML vivo ya viene desbalanceado (${integridadViva.problemas.join(' · ')}); esta intervención no lo toca`);
  }

  const dirTitulos = join(ROOT, 'data', 'propuestas', `${marketId}-${snapAntes.slug}`);
  mkdirSync(dirTitulos, { recursive: true });
  writeFileSync(
    join(dirTitulos, 'titulos.json'),
    JSON.stringify({ antes: { title: snapAntes.title }, despues: { title: tituloNuevo, metaDescription: metaNueva }, consulta: elegida.c.query }, null, 2),
    'utf8',
  );
  log(`  antes: «${snapAntes.title}» (${snapAntes.title.length})`);
  log(`  ahora: «${tituloNuevo}» (${tituloNuevo.length})`);
  log(`  meta: ${metaNueva.length} caracteres · cuerpo intacto (${snapAntes.caracteres} caracteres)`);

  const r = await escribirPublicacion({
    wpCfg,
    slug: snapAntes.slug,
    postTypes: market.wpPostTypes ?? ['posts'],
    modo: 'intervencion',
    live: {
      postId: snapAntes.postId ?? 0,
      url: snapAntes.url,
      slug: snapAntes.slug,
      status: 'publish',
      title: snapAntes.title,
      html: snapAntes.html,
      modifiedGmt: snapAntes.modifiedGmt,
    },
    html: snapAntes.html,
    // El título del post NO se toca: es el H1 que ve el lector. El que cambia
    // es el de Rank Math, que es el que sale en Google. Antes se enviaban los
    // dos y el H1 quedaba idéntico al meta título (MX régimen 612, 7-nov).
    titulo: snapAntes.title,
    meta: { title: snapAntes.title, description: metaNueva },
    // Solo extracto y metadatos: reenviar el HTML hace que WordPress lo
    // re-serialice y cambie los bloques que el plan pide conservar.
    sinContenido: true,
    campos: { titulo: snapAntes.title, extracto: metaNueva, metaTitulo: tituloNuevo, metaDescripcion: metaNueva },
    ...(planActual ? { plan: planActual } : {}),
    notificar: avisar,
  });

  // Si no quedó en POSTFLIGHT_PASS no se da nada por bueno: el pipeline ya
  // restauró el contenido anterior, así que escribir Rank Math dejaría el
  // snippet apuntando a un título que no está publicado.
  if (!r.ok) {
    log(`  publicación sin POSTFLIGHT_PASS: ${r.estado}`);
    for (const d of r.detalle.slice(0, 4)) log(`   ✖ ${d}`);
    await fallar('publicación', new Error(`la publicación no quedó en POSTFLIGHT_PASS (${r.estado}): ${r.error ?? 'sin detalle'}. ${r.detalle.slice(0, 3).join(' · ')}`));
  }
  // El id de la entrada viva es el de referencia: el pipeline puede devolverlo
  // o no, pero el snapshot lo tiene siempre.
  const postIdRank = r.postId ?? snapAntes.postId ?? 0;
  if (postIdRank <= 0) await fallar('publicación', new Error('la entrada se publicó pero no hay id para escribir Rank Math'));

  const metaRank = await guardarMetaSeo(wpCfg, postIdRank, {
    titulo: tituloNuevo,
    descripcion: metaNueva,
    keyword: elegida.c.query,
  });
  log(metaRank.ok ? 'Rank Math: meta título y meta descripción guardados (H1 intacto)' : `Rank Math: NO se guardó — ${metaRank.error}`);
  if (!metaRank.ok) {
    await fallar('publicación', new Error(`la entrada se actualizó pero Rank Math no aceptó el título ni la meta: ${metaRank.error}. El snippet en Google no cambiaría.`));
  }

  // -- Formato de la guia tambien en MINIMAL ---------------------------------
  // En una intervencion minima el cuerpo no se reescribe, asi que el formato de
  // la guia no entra por la ruta del articulo: se anade aqui, sobre el HTML que
  // ya esta vivo, y se escribe SOLO `content`.
  if ((process.env.EDITORIAL_FORMATO_GUIA ?? '1') !== '0') {
    try {
      const fuenteGuia = research.verified[0];
      const pase = await aplicarFormatoGuia({
        html: snapAntes.html,
        titulo: snapAntes.title,
        keyword: elegida.c.query,
        ...(fuenteGuia
          ? {
              fuente: {
                nombre: `${fuenteGuia.institution} · ${fuenteGuia.title}`,
                url: fuenteGuia.url,
                fecha: new Date().toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }),
              },
            }
          : {}),
        llm: cfgLlm,
      });
      if (pase.uso.llamadas > 0) acumularTokens(pase.uso.entrada + pase.uso.salida);
      if (pase.aplicado.length === 0) {
        if (pase.omitido.length > 0) log(`formato: sin cambios - ${pase.omitido.join(' · ')}`);
      } else {
        const escrito = await actualizarCuerpo(wpCfg, postIdRank, pase.html);
        if (escrito.ok) {
          log(`formato: ${pase.aplicado.join(' + ')} anadido al cuerpo`);
          if (pase.omitido.length > 0) log(`  no aplicado: ${pase.omitido.join(' · ')}`);
        } else {
          log(`formato: NO se pudo escribir el cuerpo (${escrito.error})`);
        }
      }
    } catch (e) {
      log(`formato: sin cambios - el pase fallo (${e instanceof Error ? e.message : String(e)}).`);
    }
  }

  const estadoJob = r.ok ? 'hecho' : 'fallido';
  job = touch(
    job,
    'publicado',
    {
      status: estadoJob,
      decision: elegida.decision,
      reason: elegida.motivo,
      result: {
        alcance,
        modo: 'titulos',
        consulta: elegida.c.query,
        url: snapAntes.url,
        antes: { title: snapAntes.title },
        despues: { title: tituloNuevo, metaDescription: metaNueva },
        tokens: { entrada: titulos.llm?.usage?.promptTokens ?? 0, salida: titulos.llm?.usage?.completionTokens ?? 0 },
        publicacion: r,
        rankMath: metaRank,
      },
      ...(r.ok ? {} : { error: r.error ?? 'la publicación no devolvió POSTFLIGHT_PASS' }),
    },
    new Date(),
  );
  state.jobs[job.id] = job;
  saveState(STATE_PATH, state);

  log(r.ok ? `publicado (título y meta): ${r.link ?? snapAntes.url}` : `publicación FALLÓ: ${r.error}`);

  // ── QUÉ LEAD MAGNET PUEDE LLEVAR ESTA PIEZA ──────────────────────────────
  /**
   * Una intervención mínima no pasa por el brief, así que la propuesta que vive
   * ahí nunca llegaba al aviso. Aquí se resuelve aparte y en dos pasos: primero
   * una herramienta REAL del catálogo que encaje con el tema; si no hay ninguna,
   * se propone una nueva con una llamada corta y se guarda en el backlog.
   */
  let lineaLead: string | null = propuestaLead;
  if (!lineaLead) {
    const propia = pickTool(catalogo, [elegida.c.query, tituloNuevo, metaNueva]);
    if (propia) {
      lineaLead = `HERRAMIENTA YA PUBLICADA: «${propia.name}» — ${propia.url}`;
    } else if (!offline) {
      const prop = await proponerHerramienta(cfgLlm, {
        titulo: tituloNuevo,
        consulta: elegida.c.query,
        mercado: marketId,
        extracto: metaNueva,
      });
      if (prop.usage) acumularTokens((prop.usage.promptTokens ?? 0) + (prop.usage.completionTokens ?? 0));
      if (prop.ok) {
        const guardada = guardarPropuesta(ROOT, marketId, {
          nombre: prop.nombre,
          tipo: prop.tipo,
          resuelve: prop.resuelve,
          ...(prop.entradas ? { entradas: prop.entradas } : {}),
          ...(prop.salida ? { salida: prop.salida } : {}),
          consulta: elegida.c.query,
        });
        lineaLead = lineaPropuesta(guardada.guardada);
      }
    }
  }

  await avisar(
    [
      `${r.ok ? '✅' : '⚠️'} ${marketId.toUpperCase()} · ${estadoJob} · solo título y meta`,
      '',
      `«${snapAntes.title}»`,
      `→ «${tituloNuevo}»`,
      `${metaNueva}`,
      '',
      `${snapAntes.url}`,
      `Alcance: MINIMAL (cuerpo intacto) · ${titulos.llm?.usage ? `${(titulos.llm.usage.promptTokens ?? 0) + (titulos.llm.usage.completionTokens ?? 0)} tokens` : 'sin gasto'}`,
      `Rank Math: ${metaRank.ok ? 'meta título y descripción guardados' : `NO se guardó (${metaRank.error})`}`,
          ...(lineaLead
        ? ['', 'Lead magnet para esta pieza:', lineaLead, '(no se menciona en artículo hasta que exista o se edite el cuerpo)']
        : ['', 'Lead magnet: ninguna herramienta del catálogo encaja con este tema']),
].join('\n'),
  );
  process.exit(r.ok ? 0 : 1);
}

// SECTION = una sección del cuerpo, no el artículo. El modelo entrega la
// estructura de ese bloque y el sistema lo inserta en el HTML vivo: lo que el
// plan pide conservar nunca pasa por el modelo, así que no puede perderse.
if (alcance === 'SECTION' && !offline && wpCfg && snapAntes) {
  const bloquesVivos = dividirEnBloques(snapAntes.html);
  const pista = `${cambioMinimo} ${efecto.hipotesis?.problema ?? ''}`.trim();
  const objetivo = elegirBloque(snapAntes.html, pista);
  const bloqueActual = objetivo ? bloquesVivos.find((b) => b.ancla === objetivo.ancla) : undefined;
  log(
    objetivo
      ? `sección objetivo: «${objetivo.ancla}» (coincidencia ${objetivo.puntuacion.toFixed(2)})`
      : 'sección objetivo: ninguna coincide con la hipótesis → se añade al final',
  );

  // Si el motivo es una norma nueva (prioridad del radar), la sección se AÑADE a
  // la pieza: reescribir la existente es lo que se llevaba por delante los cinco
  // bloques del calendario de Venezuela. Para un arreglo de CTR sí se reescribe.
  const porNorma = decisionDelRadar || /snat|providencia|decreto|reforma|resoluci/i.test(cambioMinimo);
  const modoSeccion = porNorma ? 'agregar' : objetivo ? 'reemplazar' : 'agregar';
  const gen = await generateSeccion(cfgArticulo, {
    consulta: elegida.c.query,
    titulo: snapAntes.title,
    url: snapAntes.url,
    modo: modoSeccion,
    ...(objetivo ? { anclaActual: objetivo.ancla } : {}),
    ...(bloqueActual ? { textoActual: bloqueActual.html } : {}),
    instruccion: [efecto.hipotesis?.problema, cambioMinimo].filter(Boolean).join(' · ') || 'mejorar la sección para responder mejor a la consulta',
    anclasExistentes: bloquesVivos.map((b) => b.ancla).filter((a): a is string => Boolean(a)),
    pais: NOMBRE_PAIS[marketId] ?? marketId.toUpperCase(),
  });
  if (gen.llm?.usage) {
    const u = gen.llm.usage;
    log(`  sección: ${u.promptTokens ?? 0}+${u.completionTokens ?? 0} tokens en ${gen.intentos} intento(s)`);
    acumularTokens((u.promptTokens ?? 0) + (u.completionTokens ?? 0));
  }
  if (!gen.ok || !gen.seccion) await fallar('contenido', new Error(`no se pudo escribir la sección: ${gen.error ?? 'sin sección'}`));
  const seccion = gen.seccion!;

  const fragmento = renderSeccion(seccion);

  // Primero se intenta AÑADIR: si la sección trae un título que la pieza no tenía,
  // entra antes de las preguntas frecuentes y nada de lo publicado se toca. Solo
  // si el título ya existe se recurre a la sustitución, que es donde el gate de
  // preservación puede bloquear.
  let htmlFinal: string;
  const mezcla = objetivo ? mezclarSecciones(snapAntes.html, fragmento) : { html: snapAntes.html, anadidas: [] as string[] };
  if (mezcla.anadidas.length > 0) {
    htmlFinal = mezcla.html;
    log(`  sección añadida sin tocar la existente: «${mezcla.anadidas[0]}»`);
  } else {
    const editado = objetivo
      ? reemplazarSeccion(snapAntes.html, objetivo.ancla!, fragmento)
      : agregarSeccion(snapAntes.html, fragmento);
    if (!editado.ok) {
      await fallar('contenido', new Error(editado.error ?? 'no se pudo aplicar la sección'));
    }
    htmlFinal = editado.html;
    // Un reemplazo de sección se lleva por delante lo que la sección nueva no
    // sabe escribir: un acordeón de preguntas frecuentes (`wp:details`), el HTML
    // de un plugin, un shortcode. Antes eso moría en el gate de preservación con
    // «UNKNOWN_BLOCK_CHANGE» y se perdían los tokens (MX, 30-11: el acordeón de
    // «Preguntas frecuentes sobre el Sorteo El Buen Fin 2026»). Se devuelven esos
    // bloques, con su HTML literal, al final de la sección nueva.
    const removido: string | undefined =
      'removido' in editado ? (editado as { removido?: string }).removido : undefined;
    const conservar = removido ? bloquesNoRegenerables(removido) : [];
    if (conservar.length > 0 && objetivo) {
      const conBloques = reemplazarSeccion(snapAntes.html, objetivo.ancla!, `${fragmento}\n${conservar.join('\n')}`);
      if (conBloques.ok) {
        htmlFinal = conBloques.html;
        log(`  sección: se conservan ${conservar.length} bloque(s) del original que la nueva no puede escribir`);
      }
    }
  }
  let activosDespues = inventarioActivos(htmlFinal);
  let gate = gateRegresion(snapAntes.activos, activosDespues);
  let recuperados: Recuperado[] = [];

  // Si el gate bloquea, antes de darlo por perdido se busca el activo en las
  // revisiones de la propia entrada. Se repone el trozo exacto que estaba
  // publicado: no se reescribe ni se añade nada nuevo.
  if (gate.bloqueado) {
    const idsDespues = new Set(activosDespues.map((a) => a.assetId));
    const faltantes = snapAntes.activos.filter(
      (a) => (a.politica === 'PROTECTED' || a.politica === 'UNKNOWN_PROTECTED') && !idsDespues.has(a.assetId),
    );
    const revisiones = snapAntes.postId ? await fetchRevisions(wpCfg, snapAntes.postId, 10) : [];
    log(`  gate bloqueado: ${faltantes.length} activo(s) perdido(s) · ${revisiones.length} revisión(es) histórica(s)`);
    if (faltantes.length > 0 && revisiones.length > 0) {
      const rep = reponerActivosPerdidos({ htmlPropuesta: htmlFinal, faltantes, revisiones });
      if (rep.recuperados.length > 0) {
        htmlFinal = rep.html;
        activosDespues = inventarioActivos(htmlFinal);
        gate = gateRegresion(snapAntes.activos, activosDespues);
        recuperados = rep.recuperados;
        for (const rec of rep.recuperados) {
          log(`  recuperado de la revisión ${rec.revisionId}: ${rec.tipo.toLowerCase()} → ${rec.destino}`);
        }
      }
      if (rep.sinRevision.length > 0) log(`  sin revisión que lo tenga: ${rep.sinRevision.join(', ')}`);
    }
    if (gate.bloqueado) {
      await fallar('publicación', new Error(`el gate de preservación bloquea la edición: ${gate.bloqueos.map((b) => `${b.codigo}: ${b.detalle}`).join(' | ')}`));
    }
  }

  const integridad = revisarHtml(htmlFinal);
  if (!integridad.ok) await fallar('publicación', new Error(`integridad HTML: ${integridad.problemas.join(' · ')}`));

  const violaciones = planActual ? validarPlanCumplido(planActual, snapAntes.activos, activosDespues) : [];
  if (violaciones.length > 0) {
    await fallar('publicación', new Error(violaciones.map((v) => `${v.codigo}: ${v.detalle}`).join(' | ')));
  }

  const palabras = seccion.paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  log(`  «${seccion.h2}» · ${palabras} palabras de prosa${seccion.component ? ` · componente ${seccion.component.type}` : ''}`);
  log(`  cuerpo: ${snapAntes.caracteres} → ${htmlFinal.length} caracteres · ${gate.conservados} activo(s) conservado(s)`);

  const dirSeccion = join(ROOT, 'data', 'propuestas', `${marketId}-${snapAntes.slug}`);
  mkdirSync(dirSeccion, { recursive: true });
  writeFileSync(join(dirSeccion, 'seccion.json'), JSON.stringify({ objetivo, seccion, consulta: elegida.c.query }, null, 2), 'utf8');
  writeFileSync(join(dirSeccion, 'articulo-editado.html'), htmlFinal, 'utf8');

  const r = await escribirPublicacion({
    wpCfg,
    slug: snapAntes.slug,
    postTypes: market.wpPostTypes ?? ['posts'],
    modo: 'intervencion',
    live: {
      postId: snapAntes.postId ?? 0,
      url: snapAntes.url,
      slug: snapAntes.slug,
      status: 'publish',
      title: snapAntes.title,
      html: snapAntes.html,
      modifiedGmt: snapAntes.modifiedGmt,
    },
    html: htmlFinal,
    titulo: snapAntes.title,
    // El título y la meta no cambian: en una intervención de sección el snippet
    // ya es el bueno y Rank Math no se toca.
    campos: { titulo: snapAntes.title },
    ...(planActual ? { plan: planActual } : {}),
    notificar: avisar,
  });

  if (!r.ok) {
    log(`  publicación sin POSTFLIGHT_PASS: ${r.estado}`);
    for (const d of r.detalle.slice(0, 4)) log(`   ✖ ${d}`);
    await fallar('publicación', new Error(`la publicación no quedó en POSTFLIGHT_PASS (${r.estado}): ${r.error ?? 'sin detalle'}. ${r.detalle.slice(0, 3).join(' · ')}`));
  }

  job = touch(
    job,
    'publicado',
    {
      status: 'hecho',
      decision: elegida.decision,
      reason: elegida.motivo,
      result: {
        alcance,
        modo: 'seccion',
        consulta: elegida.c.query,
        url: snapAntes.url,
        seccion: { ancla: objetivo?.ancla ?? null, h2: seccion.h2, componente: seccion.component?.type ?? null, palabras },
        activos: { antes: snapAntes.activos.length, despues: activosDespues.length, conservados: gate.conservados },
        ...(recuperados.length > 0 ? { recuperados } : {}),
        tokens: { entrada: gen.llm?.usage?.promptTokens ?? 0, salida: gen.llm?.usage?.completionTokens ?? 0 },
        publicacion: r,
      },
    },
    new Date(),
  );
  state.jobs[job.id] = job;
  saveState(STATE_PATH, state);

  log(r.ok ? `publicado (sección «${seccion.h2}»): ${r.link ?? snapAntes.url}` : `publicación FALLÓ: ${r.error}`);
  await avisar(
    [
      `${r.ok ? '✅' : '⚠️'} ${marketId.toUpperCase()} · ${r.ok ? 'hecho' : 'fallido'} · sección editada`,
      '',
      `${snapAntes.title}`,
      `Sección: «${seccion.h2}»${objetivo ? '' : ' (nueva)'}`,
      `${palabras} palabras · ${snapAntes.caracteres} → ${htmlFinal.length} caracteres`,
      `Bloques conservados: ${gate.conservados} de ${snapAntes.activos.length}`,
      '',
      `${snapAntes.url}`,
      `Alcance: SECTION · ${(gen.llm?.usage?.promptTokens ?? 0) + (gen.llm?.usage?.completionTokens ?? 0)} tokens`,
      // La propuesta viaja también por este camino: si solo saliera en el de
      // artículo completo, una intervención de sección la dejaría enterrada.
      ...(propuestaLead
        ? ['', 'Lead magnet para esta pieza:', propuestaLead, '(no se menciona en el artículo hasta que exista en config/tools)']
        : []),
    ].join('\n'),
  );
  process.exit(r.ok ? 0 : 1);
}

// ── Autorreparación: generar → evaluar → corregir SOLO lo que falta ────────
// El primer intento escribe. Si una puerta rechaza, los siguientes corrigen los
// bloques ausentes (no regeneran el artículo) y el último va con el alias
// rápido: corregir es más fácil que escribir y el trabajo no se queda a medias
// por presupuesto. Si tras tres intentos no pasa, no se publica y se avisa con
// el motivo exacto; nunca se publica un artículo genérico.
const MINIMO_SEO = Number(process.env.EDITORIAL_MINIMO_SEO ?? 76);
const maxReparaciones = offline ? 1 : Math.max(1, Number(process.env.EDITORIAL_REPARACION_INTENTOS ?? 3));
const cfgReparacion: LlmConfig = {
  ...cfgArticulo,
  alias: process.env.EDITORIAL_MODEL_ALIAS_REPARACION ?? 'alegra-fast',
};
const reglasDraft = { ...DEFAULT_RULES, requiereLeadMagnet: Boolean(herramienta) };
const scopeMercado = { host: market.host, pathPrefix: market.basePath };

/**
 * Slug con el que se va a publicar un artículo nuevo.
 *
 * Vive aquí arriba porque la evaluación también lo necesita: la puerta juzgaba
 * el slug que proponía el modelo mientras la publicación usaba el derivado, así
 * que un artículo con la keyword en su URL real podía fallar por `keyword_url`
 * tres veces seguidas sin que nadie pudiera arreglarlo. Lo que se puntúa tiene
 * que ser lo que se publica.
 */
const slugPublicable = (c: { primaryKeyword: string; slug?: string }): string => {
  const kw = c.primaryKeyword
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const propuesto = (c.slug ?? '').toLowerCase().trim();
  const raiz = kw.split('-')[0] ?? kw;
  if (propuesto.includes(raiz) && propuesto.length > kw.length + 2) return propuesto;
  const prefijo = elegida.funnel === 'MOFU' ? 'como' : elegida.funnel === 'BOFU' ? 'precio-de' : 'que-es';
  return `${prefijo}-${kw}`;
};
const llamadas: LlmResponse[] = [];
// El objeto (y no un `let`) evita que TypeScript estreche la variable al `null`
// inicial: la asignación ocurre dentro del callback de validación.
const ultima: { evaluacion: Evaluacion | null } = { evaluacion: null };
type Borrador = { html: string; content: DraftContent; resultado: DraftResult };

/** Los H2 que ya tiene el artículo: la reparación por secciones no los repite. */
const titulosH2 = (html: string): string[] =>
  [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map((m) => (m[1] ?? '').replace(/<[^>]+>/g, '').trim())
    .filter((t) => t.length > 0);

/** Último borrador generado: es la base de la reparación por secciones. */
let ultimoBorrador: Borrador | null = null;

const generarIntento = async (
  instruccion: string,
  intento: number,
  modelo: 'principal' | 'barato',
  contexto?: { faltantes: Array<{ id: string; nivel: string; descripcion?: string }>; errores: string[] },
): Promise<Borrador> => {
  const cfg = modelo === 'barato' ? cfgReparacion : cfgArticulo;
  if (instruccion) log(`reparación ${intento}/${maxReparaciones} · alias ${cfg.alias} · corrige solo lo que falta`);

  // Reparación quirúrgica: si lo que falta es CONTENIDO y ya hay un artículo,
  // se piden solo las secciones nuevas (~3.000 tokens) y se anexan, en vez de
  // reescribir 3.000 palabras (~20.000). Con tres intentos eso era pagar el
  // artículo cuatro veces. Si no consigue añadir nada, sigue el camino de
  // siempre (artículo completo) más abajo.
  //
  // Solo cuenta lo que se arregla escribiendo: los bloqueos del plan («no
  // elimines esta tabla») no se resuelven añadiendo secciones, así que con ellos
  // se va directo al artículo completo.
  const CODIGOS_PLAN = /^(ASSET_REMOVAL_BLOCKED|PLAN_VIOLATION|SOURCE_REMOVAL_BLOCKED|UNKNOWN_BLOCK_CHANGE)$/;
  const faltantesDeContenido = (contexto?.faltantes ?? []).filter((f) => !CODIGOS_PLAN.test(f.id));
  if (instruccion && faltantesDeContenido.length > 0 && ultimoBorrador && !offline) {
    const previo = ultimoBorrador;
    const faltantes = faltantesDeContenido.map((f) => (f.descripcion ? `${f.id}: ${f.descripcion}` : f.id));
    const r = await repararSecciones(cfg, {
      mercado: marketId,
      consulta: elegida.c.query,
      ...(draftReq.controles ? { controles: draftReq.controles } : {}),
      existentes: titulosH2(previo.html),
      faltantes,
    });
    llamadas.push(...r.llm);
    if (r.ok) {
      const mezcla = mezclarSecciones(previo.html, r.secciones.map((s) => s.html).join('\n'));
      if (mezcla.anadidas.length > 0) {
        log(`  reparación por secciones: ${mezcla.anadidas.length} nueva(s) · ${r.secciones.map((s) => s.titulo || 'sin título').join(' · ')}`);
        const b: Borrador = { html: mezcla.html, content: previo.content, resultado: previo.resultado };
        ultimoBorrador = b;
        return b;
      }
      log('  reparación por secciones: el modelo devolvió secciones que ya existían');
    } else {
      log(`  reparación por secciones: ${r.error ?? 'sin secciones'} · se pide el artículo completo`);
    }
  }

  const r = offline
    ? await generateDraft(cfgLlm, draftReq, async () => ({
        ok: true,
        text: JSON.stringify(fx!.draftContent),
        model: 'fixture',
        latencyMs: 0,
        usage: { promptTokens: 0, completionTokens: 0 },
      }))
    : await generateDraft(cfg, {
        ...draftReq,
        ...(planTexto ? { planTexto } : {}),
        ...(instruccion ? { correccion: instruccion } : {}),
        // Una llamada por intento: el reintento lo decide el bucle, no el
        // generador, para poder cambiar de alias en el último.
        intentosMaximos: 1,
      });
  llamadas.push(...(r.llm ?? []));
  if (!r.html || !r.content) {
    await fallar('contenido', new Error(r.error ?? 'no se pudo generar el artículo'));
  }
  const b: Borrador = { html: r.html!, content: r.content!, resultado: r };
  ultimoBorrador = b;
  return b;
};

// Opciones del ultimo intento: permiten reevaluar el articulo despues de
// anadirle el formato, con las mismas reglas, antes de publicarlo.
let opcionesUltimoIntento: Parameters<typeof evaluarArticulo>[1] | null = null;
/**
 * El HTML que se va a publicar es un cuerpo VIVO fusionado (artículo publicado +
 * secciones nuevas), no un artículo nuevo. Ahí no existen las compuertas del
 * armazón (H1, ficha `ie-num`, botón de lead magnet): las pone el tema o son de
 * una pieza nueva. Saberlo cambia qué se puede re-evaluar después del formato.
 */
let cuerpoFusionado = false;

const reparacion = await repararHastaAprobar<Borrador>({
  generar: generarIntento,
  validar: async (b) => {
    const opcionesEval = {
      // El slug que se puntúa es el que se va a publicar, no el que propuso el
      // modelo: si no coinciden, `keyword_url` falla en un artículo correcto.
      contenido: restauracion ? b.content : { ...b.content, slug: slugPublicable(b.content) },
      market: marketId,
      scope: scopeMercado,
      reglas: reglasDraft,
      minimoSeo: MINIMO_SEO,
      senalesTipo: [elegida.c.query, b.content.primaryKeyword, b.content.slug],
      // Solo en una pieza nueva: la consulta es la razón de existir de la URL.
      ...(decision.estado === 'CREATE_CANDIDATE' ? { consultaObjetivo: elegida.c.query } : {}),
      ...(dominiosOficiales.length > 0 ? { dominiosOficiales } : {}),
      ...(research.sinCoberturaTematica ? { fuenteOficialOpcional: true } : {}),
      ...(restauracion ? { slugFijo: true } : {}),
      ...(market.terminologia ? { terminologia: market.terminologia } : {}),
      ...(enlacesProductos.length > 0 ? { minProductos: Math.min(2, enlacesProductos.length) } : {}),
      ...(briefObj && briefObj.outline.length >= 3
        ? { outline: briefObj.outline.map((o) => ({ h2: o.h2, h3: o.h3, keywords: o.keywords })) }
        : {}),
      // Puertas de la etapa 5: se pueden apagar con EDITORIAL_PUERTAS=0.
      puertas: (process.env.EDITORIAL_PUERTAS ?? '1') !== '0',
    };
    opcionesUltimoIntento = opcionesEval;
    let ev = evaluarArticulo(b.html, opcionesEval);
    ultima.evaluacion = ev;
    // Una reescritura que borra tablas, listas de pasos o fuentes de la entrada
    // viva no es una reescritura: es otro artículo sobre la misma URL. Antes esto
    // solo se detectaba al publicar (27-11: 54 bloques eliminados, 69.000 tokens
    // tirados y la prioridad roja de Venezuela sin tocar). Ahora entra en el bucle
    // de reparación, que ya sabe reintentar con la lista de lo que no se toca.
    let violaPlan = planActual
      ? validarPlanCumplido(planActual, snapAntes?.activos ?? [], inventarioActivos(b.html))
      : [];

    // ── ANEXAR EN VEZ DE REESCRIBIR ─────────────────────────────────────────
    // Si el único problema es que el borrador borró bloques protegidos, no se
    // tira el trabajo ni se publica un cuerpo nuevo: se toma el artículo
    // publicado y se le añaden solo las secciones que no tenía. El resultado no
    // puede perder nada porque el original entra literal.
    if (
      violaPlan.length > 0 &&
      planActual &&
      snapAntes?.html &&
      violaPlan.every((v) => v.codigo === 'ASSET_REMOVAL_BLOCKED')
    ) {
      const mezcla = mezclarSecciones(snapAntes.html, b.html);
      if (mezcla.anadidas.length > 0) {
        const violaMezcla = validarPlanCumplido(planActual, snapAntes.activos, inventarioActivos(mezcla.html));
        if (violaMezcla.length === 0) {
          b.html = mezcla.html;
          cuerpoFusionado = true;
          // NO se vuelve a evaluar el HTML fusionado con las reglas del artículo
          // nuevo. El cuerpo vivo NO tiene `<h1>` (lo imprime el tema), ni ficha
          // `ie-num`, ni botón de lead magnet: son el armazón de una pieza nueva.
          // Evaluarlo así lo tumbaba siempre en las cuatro compuertas del armazón
          // y se perdían los tres intentos (PA, 30-11: «hay 0 H1» + ficha + botón,
          // con el artículo del modelo correcto). Se conserva la evaluación del
          // artículo que escribió el modelo —ahí esas compuertas sí son exigibles—
          // y del anexo solo se comprueba lo que le toca: que no pierda nada.
          violaPlan = [];
          log(
            `  anexo: ${mezcla.anadidas.length} sección(es) nueva(s) sobre el artículo publicado` +
              (mezcla.descartadas > 0 ? ` · ${mezcla.descartadas} repetida(s) descartada(s)` : ''),
          );
        }
      }
    }

    if (violaPlan.length > 0) {
      log(`  plan: ${violaPlan.length} bloque(s) protegidos eliminados en este intento`);
    }
    log(`  evaluación: ${resumenEvaluacion(ev)} · ${ev.faltantes.length} requisito(s) sin cubrir`);
    return {
      ok: ev.ok && violaPlan.length === 0,
      faltantes: [
        ...ev.faltantes,
        ...violaPlan.map((v) => ({
          id: v.codigo,
          nivel: 'critico',
          descripcion: `no elimines este bloque de la entrada: ${v.detalle}`,
        })),
      ],
      errores: ev.errores,
    };
  },
  iniciales: {
    faltantes: [],
    maxIntentos: maxReparaciones,
    ...(planActual
      ? {
          protegidos: (snapAntes?.activos ?? [])
            .filter((a) => planActual!.preserveExactly.includes(a.assetId))
            .slice(0, 10)
            .map((a) => a.muestra),
        }
      : {}),
  },
});

if (!reparacion.valor) {
  await fallar('contenido', new Error(`no se pudo generar el artículo: ${reparacion.motivo}`));
}
const borrador = reparacion.valor;

// ── 6.b AFIRMACIONES COMPROBABLES ───────────────────────────────────────────
/**
 * Un enlace que abre no aprueba una afirmación. Aquí se lee la fuente enlazada y
 * se comprueba que el texto respalde la cifra y los términos de la frase.
 *
 * Reparto de `citas.py` (pipeline de Colombia), que es lo que hace útil la
 * compuerta: **bloquea solo lo demostrable** y avisa lo que no se pudo comprobar.
 *
 *   EDITORIAL_AFIRMACIONES=1        comprueba y avisa (defecto)
 *   EDITORIAL_AFIRMACIONES=bloquea  además impide publicar cuando la fuente
 *                                   EXISTE y no contiene la cifra o los términos
 *
 * Antes era `bloquea` contra cualquier `pendiente`: con las fuentes fiscales en
 * PDF, eso apagaba el mercado entero (un PDF no se puede leer, y eso no es una
 * afirmación falsa). Y estaba apagada por defecto, así que la única compuerta de
 * verdad del pipeline no corría nunca.
 */
let afirmacionesAviso: string | null = null;
const modoAfirmaciones = process.env.EDITORIAL_AFIRMACIONES ?? '1';
if (modoAfirmaciones !== '0') {
  const enlaces = [
    ...new Set(
      [...borrador.html.matchAll(/href="(https?:\/\/[^"]+)"/gi)]
        .map((m) => m[1]!)
        .filter((u) => !/blog\.alegra\.com|alegra\.com/i.test(u)),
    ),
  ];
  const leidas = new Map();
  // En paralelo: doce fuentes en serie pueden sumar seis minutos de espera y la
  // corrida ya es larga. El límite de tiempo está dentro de `leerFuente`.
  const pares = await Promise.all(enlaces.slice(0, 12).map(async (url) => [url, await leerFuente(url)] as const));
  for (const [url, fuente] of pares) leidas.set(url, fuente);
  const v = verificarArticulo(borrador.html, leidas);
  // «Demostrable» = la fuente se leyó y no respalda la frase, o el enlace no
  // existe. Un 403, un PDF o un timeout NO son demostrables: quedan como aviso.
  const demostrables = v.resultados.filter(
    (r) =>
      r.veredicto !== 'respaldada' &&
      (/la fuente no existe/i.test(r.motivo) ||
        /la fuente no contiene la cifra/i.test(r.motivo) ||
        /la fuente no trata los términos centrales/i.test(r.motivo)),
  );
  log('');
  log(
    `afirmaciones: ${v.afirmaciones.length} comprobable(s) · ${v.resumen.respaldada} respaldada(s) · ` +
      `${v.resumen.pendiente} pendiente(s) · ${demostrables.length} sin respaldo demostrable`,
  );
  for (const r of v.resultados.filter((x) => x.veredicto !== 'respaldada').slice(0, 8)) {
    log(`  ⚑ ${r.veredicto}: ${r.motivo}`);
    log(`     «${r.afirmacion.frase.slice(0, 120)}${r.afirmacion.frase.length > 120 ? '…' : ''}»`);
  }
  afirmacionesAviso =
    v.afirmaciones.length === 0
      ? null
      : `afirmaciones: ${v.resumen.respaldada}/${v.afirmaciones.length} respaldadas${demostrables.length > 0 ? ` · ${demostrables.length} SIN RESPALDO` : ''}`;
  if (modoAfirmaciones === 'bloquea' && demostrables.length > 0) {
    await fallar(
      'afirmaciones',
      new Error(
        `${demostrables.length} afirmación(es) con la fuente leída y sin respaldo: ${demostrables
          .slice(0, 3)
          .map((r) => r.motivo)
          .join('; ')}. No se publica: se corrige la frase o se cambia la fuente.`,
      ),
    );
  }
}
// `fallar` termina el proceso, así que el `??` deja el tipo resuelto.
const evaluacion: Evaluacion =
  ultima.evaluacion ?? (await fallar('contenido', new Error('ningún intento llegó a evaluarse: no hay artículo que publicar')));
if (!reparacion.ok) {
  // No se publica, pero el trabajo no se tira: queda el último intento en disco
  // con el diagnóstico, en vez de un «falló» sin nada que revisar.
  const rechazado = join(ROOT, 'data', 'propuestas', `${marketId}-rechazado-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  mkdirSync(rechazado, { recursive: true });
  writeFileSync(join(rechazado, 'articulo.html'), borrador.html, 'utf8');
  writeFileSync(join(rechazado, 'contenido.json'), JSON.stringify(borrador.content, null, 2), 'utf8');
  writeFileSync(
    join(rechazado, 'evaluacion.json'),
    JSON.stringify(
      { tipo: evaluacion.tipo, errores: evaluacion.errores, faltantes: evaluacion.faltantes, intentos: reparacion.intentos },
      null,
      2,
    ),
    'utf8',
  );
  // Rastro del contrato: sin esto un rechazo no se puede explicar —ni repetir—
  // porque el brief, lo que se le pidió al redactor y lo que se validó no
  // quedaban en ningún sitio.
  try {
    if (briefObj) writeFileSync(join(rechazado, 'brief.json'), JSON.stringify(briefObj, null, 2), 'utf8');
    writeFileSync(
      join(rechazado, 'asignaciones.json'),
      JSON.stringify((briefObj?.outline ?? []).map((o) => ({ h2: o.h2, keywords: o.keywords })), null, 2),
      'utf8',
    );
    writeFileSync(join(rechazado, 'contrato-redactor.txt'), buildUserPrompt(draftReq), 'utf8');
  } catch {
    /* el rechazo ya está registrado; el rastro es un extra */
  }
  await fallar(
    'contenido',
    new Error(
      `el artículo no pasó la validación tras ${reparacion.intentos.length} intento(s): ${reparacion.motivo}. ` +
        `Bloqueantes sin cubrir: ${evaluacion.faltantes.filter((f) => f.nivel === 'MUST_COVER').map((f) => f.id).join(', ') || 'ninguno'}. ` +
        `Último intento guardado en ${rechazado}`,
    ),
  );
}
log(
  `reparación: ${reparacion.intentos.map((i) => `#${i.n} ${i.modelo ?? 'principal'}${i.error.length ? ` (${i.error.slice(0, 3).join(', ')})` : ' ✓'}`).join(' · ')}`,
);
// -- Formato de la guia IE (5.1 y 5.2) antes de publicar ---------------------
// Se anade al articulo ya validado y se vuelve a evaluar con las mismas reglas.
// Si el formato rompe una puerta o el HTML, se publica sin el: el formato nunca
// puede impedir que salga un articulo que ya estaba aprobado.
if ((process.env.EDITORIAL_FORMATO_GUIA ?? '1') !== '0') {
  try {
    const fuenteGuia = research.verified[0];
    const pase = await aplicarFormatoGuia({
      html: borrador.html,
      titulo: h1De(borrador.html, borrador.content.primaryKeyword),
      keyword: borrador.content.primaryKeyword,
      ...(fuenteGuia
        ? {
            fuente: {
              nombre: `${fuenteGuia.institution} · ${fuenteGuia.title}`,
              url: fuenteGuia.url,
              fecha: new Date().toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }),
            },
          }
        : {}),
      llm: cfgLlm,
    });

    if (pase.uso.llamadas > 0) {
      llamadas.push({
        ok: true,
        text: '',
        model: 'formato-guia',
        latencyMs: 0,
        usage: {
          promptTokens: pase.uso.entrada,
          completionTokens: pase.uso.salida,
          ...(pase.uso.razonamiento > 0 ? { reasoningTokens: pase.uso.razonamiento } : {}),
        },
      });
    }

    if (pase.aplicado.length === 0) {
      if (pase.omitido.length > 0) log(`formato: sin cambios - ${pase.omitido.join(' · ')}`);
    } else {
      // En un cuerpo fusionado no se puede re-evaluar el armazón (H1, ficha):
      // el formato se descartaría siempre y la intervención perdería la guía IE.
      // Ahí se comprueba lo que sí importa: que el HTML siga íntegro y que el
      // texto del original siga completo.
      const integridadPase = revisarHtml(pase.html);
      const conservaTexto = textoConservado(borrador.html, pase.html);
      const rev =
        opcionesUltimoIntento && !cuerpoFusionado ? evaluarArticulo(pase.html, opcionesUltimoIntento) : null;
      if (!integridadPase.ok) {
        log(`formato: DESCARTADO (el HTML quedaría roto: ${integridadPase.problemas.slice(0, 2).join(' · ')}) - se publica sin formato`);
      } else if (!conservaTexto) {
        log('formato: DESCARTADO (perdería texto del artículo) - se publica sin formato');
      } else if (rev && !rev.ok) {
        log(`formato: DESCARTADO (${rev.faltantes.length} requisito(s) sin cubrir) - se publica sin formato`);
      } else {
        borrador.html = pase.html;
        log(`formato: ${pase.aplicado.join(' + ')}`);
        if (pase.omitido.length > 0) log(`  no aplicado: ${pase.omitido.join(' · ')}`);
      }
    }
  } catch (e) {
    log(`formato: sin cambios - el pase fallo (${e instanceof Error ? e.message : String(e)}). Se publica sin formato.`);
  }
}

const contenido = borrador.content;

// Gasto real de la corrida, sumando TODOS los intentos: el reintento es la
// fuga de tokens, así que contarlo solo en el primero esconde el coste.
const uso = llamadas.reduce(
  (a, r) => ({
    entrada: a.entrada + (r.usage?.promptTokens ?? 0),
    salida: a.salida + (r.usage?.completionTokens ?? 0),
    razonamiento: a.razonamiento + (r.usage?.reasoningTokens ?? 0),
    llamadas: a.llamadas + 1,
  }),
  { entrada: 0, salida: 0, razonamiento: 0, llamadas: 0 },
);
log(
  `tokens: ${uso.entrada + uso.salida} (entrada ${uso.entrada} · salida ${uso.salida} · razonamiento ${uso.razonamiento}) en ${uso.llamadas} llamada(s)`,
);
// El brief ya quedó contado cuando se pagó; aquí se suma la redacción.
acumularTokens(uso.entrada + uso.salida);
// Restaurar no elige slug: se publica en la URL que ya tenía historial. Cambiarlo
// tiraría a la basura lo que Google sabe de la página.
// En contenido nuevo la URL forma parte del SEO: se busca una long tail que
// describa la intención (qué es, cómo se hace, paso a paso) y que contenga la
// keyword. Si el modelo ya propuso una que la incluye, se respeta.
const slug = kind === 'nuevo' ? (restauracion?.slug ?? slugPublicable(contenido)) : contenido.slug;
const dir = join(ROOT, 'data', 'propuestas', offline ? `${marketId}-${slug}-offline` : `${marketId}-${slug}`);
mkdirSync(dir, { recursive: true });


// Si el artículo necesita una herramienta que no existe, queda la alerta para
// construirla en Claude. Nunca se promete un activo inexistente.
const alertaHerramienta = herramienta
  ? null
  : writeToolAlert({
      root: ROOT,
      marketId,
      slug,
      articleTitle: contenido.title,
      idea: {
        title: contenido.leadMagnet?.title ?? `Herramienta para «${elegida.c.query}»`,
        description: contenido.leadMagnet?.description ?? 'Activo diferencial que el artículo necesita y no existe en el catálogo del mercado.',
      },
      ...(research.verified[0]?.url ? { sourceUrl: research.verified[0].url } : {}),
    });
// Imagen principal (1200×630). Se genera antes de escribir el HTML para que la
// entrada salga con portada, no solo con la infografía cuadrada.
mkdirSync(dir, { recursive: true });

// Portada: foto real generada con alegra-image (sin letras, sin logos).
// Solo para contenido nuevo; en una optimización se respeta la que ya tiene.
const necesitaPortada = kind === 'nuevo';

// Foto solo para contenido nuevo. En una optimización se conserva la imagen
// destacada que ya tiene la entrada: cambiarla no es parte del trabajo.
let foto: { ok: boolean; error?: string } = { ok: false, error: 'la entrada ya tiene su imagen de portada' };
if (necesitaPortada && !offline) {
  const primero = await generarFotoPortada(
    { titulo: contenido.h1, tema: elegida.c.query, pais: NOMBRE_PAIS[marketId] ?? marketId.toUpperCase() },
    join(dir, 'portada.png'),
    cfgLlm,
  );
  if (primero.ok) {
    foto = primero;
  } else {
    log(`portada: primer intento falló (${primero.error}); se reintenta`);
    const segundo = await generarFotoPortada(
      { titulo: contenido.h1, tema: elegida.c.query, pais: NOMBRE_PAIS[marketId] ?? marketId.toUpperCase() },
      join(dir, 'portada.png'),
      cfgLlm,
    );
    foto = segundo;
    if (!segundo.ok) {
      // Nunca se publica un artículo sin portada.
      await fallar('portada', new Error(`no se pudo generar la foto de portada: ${segundo.error}. No se publica nada.`), 'necesita_datos');
    }
  }
  log(`portada: foto generada`);
}

const portada = foto.ok ? { ok: true as const, width: 1536, height: 1024 } : { ok: false as const };

// La figura solo va en la copia local (ahí el archivo está al lado). En
// WordPress la imagen destacada ya la coloca el tema: dentro del contenido
// quedaría duplicada y con una ruta relativa rota.
let htmlLocal = borrador.html;
if (foto.ok) {
  htmlLocal = htmlLocal.replace(
    '</h1>',
    `</h1>\n<figure class="ie-hero"><img src="portada.png" alt="${contenido.h1.replace(/"/g, '&quot;')}" width="1200" height="630" loading="eager"></figure>`,
  );
}

// En WordPress el título lo imprime el tema. Si el contenido lleva su propio H1
// salen dos títulos: se quita solo en la copia que se publica.
const htmlPublicacion = htmlLocal
  .replace(/<h1[\s\S]*?<\/h1>\s*/i, '')
  .replace(/<figure class="ie-hero">[\s\S]*?<\/figure>\s*/gi, '');
writeFileSync(join(dir, 'articulo.html'), htmlLocal, 'utf8');
writeFileSync(join(dir, 'brief.md'), briefMd, 'utf8');
writeFileSync(join(dir, 'contenido.json'), JSON.stringify(contenido, null, 2), 'utf8');

log(`intentos: ${reparacion.intentos.length} · ${evaluacion.tecnica.metrics.words} palabras · ${evaluacion.tecnica.metrics.h2} H2 · ${evaluacion.tecnica.metrics.h3} H3`);
log(`forma: ${evaluacion.forma?.shape ?? 'n/d'} (${evaluacion.forma?.metrics.sections ?? 0} secciones · ${evaluacion.forma?.metrics.faqs ?? 0} FAQ · ${evaluacion.forma?.metrics.interlinks ?? 0} enlaces)`);
log(
  herramienta
    ? `herramienta: ${herramienta.name}`
    : `ALERTA: herramienta nueva a construir en Claude → ${alertaHerramienta?.path}`,
);
log(`validación: ${evaluacion.ok ? 'PASA' : 'NO PASA'} · ${evaluacion.errores.length} error(es) · ${evaluacion.avisos.length} aviso(s)`);
if (!evaluacion.ok) for (const e of evaluacion.errores) log(`   ✖ ${e}`);

// ── 6.b PUNTUACIÓN TIPO RANK MATH ───────────────────────────────────────────
// Rank Math no expone su nota por la API: la paridad la calcula evaluarArticulo
// sobre el mismo HTML que se publica, con el mínimo como puerta del bucle.
const puntaje = evaluacion.seo;
const bloqueantesSeo = puntaje ? bloqueantesDe(puntaje) : [];
log(
  `Rank Math (paridad): ${puntaje?.total ?? 0}/100 · mínimo ${MINIMO_SEO} · ${puntaje && esAprobado(puntaje, MINIMO_SEO) ? 'OK' : 'INSUFICIENTE'}` +
    (bloqueantesSeo.length > 0 ? ` · bloqueante: ${bloqueantesSeo.map((f) => `${f.id} (${f.detalle})`).join(' · ')}` : ''),
);
if (puntaje && puntaje.fallidos.length > 0) {
  log(`   falla: ${puntaje.fallidos.map((f) => `${f.id} (${f.detalle})`).join(' · ')}`);
}
// ── 6.c COMPLETITUD (separada del SEO) ──────────────────────────────────────
// El tipo se clasifica ANTES de exigir: una comparación («alegra vs contalink»)
// no necesita fuente del SAT, necesita tabla y enlaces a los productos.
const comp2 = evaluacion.completitud;
log(`completitud (${evaluacion.tipo}): ${comp2.estado} · AEO estructural ${evaluacion.aeo.aeoStructural}/100 · motores ${evaluacion.aeo.engineMonitoring}`);
if (comp2.faltantes.length > 0) log(`   falta: ${comp2.faltantes.map((f) => `${f.id}${f.nivel === 'MUST_COVER' ? '*' : ''}`).join(' · ')}`);

// ── 7. INFOGRAFÍA ───────────────────────────────────────────────────────────
sep('7. Infografía');

const tarjetas = contenido.sections.slice(0, 4).map((s) => ({
  title: s.h2.replace(/^(¿|¡)/, '').slice(0, 60),
  text: (s.paragraphs[0] ?? '').slice(0, 150),
}));

const htmlInfo = writeInfographicHtml(join(dir, 'infografia.html'), {
  line1: contenido.title.split(':')[0]!.slice(0, 42),
  line2: (contenido.title.split(':')[1] ?? 'guía práctica').trim().slice(0, 42),
  subtitle: contenido.metaDescription.slice(0, 90),
  cards: tarjetas.length >= 4 ? tarjetas : [],
  steps: ['Revisa el requisito vigente', 'Aplica el procedimiento', 'Verifica el resultado'],
  source: research.verified[0]
    ? `Fuente: ${research.verified[0].institution}. Consulta: ${new Date().toISOString().slice(0, 10)}.`
    : 'Sin fuente oficial verificada en esta corrida.',
});

const render = renderInfographic(htmlInfo, join(dir, 'infografia.png'));
if (render.ok) log(`infografía: ${render.width}×${render.height} · ${render.png}`);
else log(`infografía: NO generada — ${render.error}`);

// ── 8. CIERRE ───────────────────────────────────────────────────────────────
sep('8. Resultado');

const bloqueos: string[] = [];
if (!evaluacion.ok) bloqueos.push(`validación técnica: ${evaluacion.errores.length} error(es)`);
if (!render.ok) bloqueos.push(`infografía: ${render.error}`);
bloqueos.push('infografía no integrada en el artículo: requiere subida a medios de WordPress (paso no habilitado)');
bloqueos.push('el artículo no se creó en WordPress en este paso: el estado final lo decide el semáforo y EDITORIAL_AUTOPUBLICAR_HASTA');

const propuesta = [
  `# Propuesta — ${contenido.title}`,
  '',
  `**Mercado:** ${market.countryCode} · **Decisión:** ${elegida.decision} · **Consulta:** «${elegida.c.query}»`,
  `**Motivo:** ${elegida.motivo}`,
  '',
  `## Estado`,
  `- Validación técnica: ${evaluacion.ok ? 'PASA' : 'NO PASA'} (${evaluacion.errores.length} errores, ${evaluacion.avisos.length} avisos)`,
  `- Forma editorial: **${evaluacion.forma?.shape ?? 'n/d'}** (${evaluacion.forma?.metrics.sections ?? 0} secciones, ${evaluacion.forma?.metrics.faqs ?? 0} FAQ, ${evaluacion.forma?.metrics.interlinks ?? 0} enlaces internos)`,
  `- Herramienta: ${herramienta ? `${herramienta.name}` : `ninguna del catálogo — alerta creada en \`${alertaHerramienta?.path ?? ''}\``}`,
  `- Palabras: ${evaluacion.tecnica.metrics.words} · H2: ${evaluacion.tecnica.metrics.h2} · H3: ${evaluacion.tecnica.metrics.h3} · componentes: ${evaluacion.tecnica.metrics.components}`,
  `- Enlaces internos: ${evaluacion.tecnica.metrics.internalLinks} · densidad keyword: ${evaluacion.tecnica.metrics.keywordDensity}%`,
  `- Completitud (${evaluacion.tipo}): ${evaluacion.completitud.estado} · AEO ${evaluacion.aeo.aeoStructural}/100 · intentos de redacción: ${reparacion.intentos.length}`,
  `- Infografía: ${render.ok ? 'generada 1080×1080' : 'no generada'}`,
  '',
  '## Fuentes oficiales verificadas',
  ...research.verified.map((s) => `- ${s.institution} — [${s.title}](${s.url}) · HTTP ${s.verifiedHttp} · ${s.verifiedAt}`),
  '',
  '## Bloqueos para publicar',
  ...bloqueos.map((x) => `- ${x}`),
  '',
  '## Archivos',
  '- `articulo.html` — contenido listo para pegar',
  '- `brief.md` — razonamiento editorial',
  '- `infografia.html` / `infografia.png` — pieza visual',
  '- `contenido.json` — estructura y metadatos',
].join('\n');

writeFileSync(join(dir, 'PROPUESTA.md'), propuesta, 'utf8');

// ── 8. PUBLICACIÓN EN WORDPRESS ─────────────────────────────────────────────
sep('8. Publicación');

// Nada se publica con el HTML roto: un bloque sin cerrar rompe el tema entero.
const integridad = revisarHtml(htmlPublicacion);
if (!integridad.ok) {
  log(`HTML NO íntegro: ${integridad.problemas.join(' · ')}`);
  await fallar('integridad', new Error(`el HTML no está íntegro: ${integridad.problemas.join(' | ')}`));
}
type Pub = { ok: boolean; modo: string; postId?: number; link?: string; estado?: string; error?: string; mediaId?: number; slugCambiado?: boolean };
let pub: Pub | null = null;
// Lo que el aviso final necesita y se calcula dentro del bloque de publicación.
let etiquetasAsignadas: number[] = [];
let metaSeoOk: boolean | null = null;
/**
 * Lo que devuelve la URL pública al leerla como un visitante, después de
 * publicar. El postflight de la API dice «quedó guardado»; esto dice «esto es lo
 * que ve el lector» (título, meta, canonical, noindex, H1). Ver `postflight.ts`.
 */
let revisionPublicada: VerificacionPagina | null = null;

// ── Semáforo y autopublicación ──────────────────────────────────────────────
// El estado final lo decide el SEMÁFORO del artículo, no una bandera de línea de
// comandos. `NUNCA` (defecto) deja todo en borrador; `VERDE` publica solo lo
// impecable; `AMARILLO` publica también lo que tiene fallos menores.
//
// Por qué el defecto es borrador: una compuerta nueva (o un arreglo del
// postflight) no puede publicar de golpe en tres blogs. El artículo queda
// escrito, validado y a un clic; y el aviso dice por qué no salió.
const semaforoArticulo: 'VERDE' | 'AMARILLO' | 'ROJO' = (() => {
  const criticos =
    evaluacion.integridad.ok &&
    evaluacion.errores.length === 0 &&
    evaluacion.completitud.aprobado &&
    research.verified.length > 0 &&
    evaluacion.seo !== null;
  if (!criticos) return 'ROJO';
  const importantes = evaluacion.avisos.length === 0 && (evaluacion.seo?.chequeos ?? []).every((c) => c.ok);
  return importantes ? 'VERDE' : 'AMARILLO';
})();
const AUTOPUBLICAR_HASTA = (process.env.EDITORIAL_AUTOPUBLICAR_HASTA ?? 'NUNCA').toUpperCase();
const NIVEL_AUTOPUBLICACION: Record<string, number> = { NUNCA: 0, VERDE: 1, AMARILLO: 2, ROJO: 3 };
const nivelSemaforo = ({ VERDE: 1, AMARILLO: 2, ROJO: 3 } as const)[semaforoArticulo];
const limiteAutopublicacion = NIVEL_AUTOPUBLICACION[AUTOPUBLICAR_HASTA] ?? 0;
const forzarBorrador =
  offline ||
  flag('borrador') ||
  process.env.EDITORIAL_NUEVOS_BORRADOR === '1' ||
  nivelSemaforo > limiteAutopublicacion;
// Una intervención NO puede pasar a borrador: la pieza ya está viva y lo que
// cambia es su contenido. Solo la creación (y la restauración de una URL rota)
// eligen estado.
const estadoDestino: 'publish' | 'draft' = kind === 'nuevo' && forzarBorrador ? 'draft' : 'publish';
log(
  `estado final: ${estadoDestino === 'publish' ? 'publicado' : 'borrador'} · semáforo ${semaforoArticulo}` +
    ` · autopublicación hasta ${AUTOPUBLICAR_HASTA}${forzarBorrador && kind !== 'nuevo' ? ' (una intervención no se archiva)' : ''}`,
);

if (offline) {
  log('modo offline: no se publica');
} else if (!evaluacion.ok) {
  log('validación fallida: no se publica');
} else if (!wpCfg) {
  log('sin credenciales de WordPress: no se publica');
} else {
  const media = necesitaPortada && foto.ok
    ? await subirMedia(wpCfg, join(dir, 'portada.png'), contenido.title)
    : { ok: false as const, error: 'la entrada conserva su imagen destacada' };
  log(media.ok ? `portada en la biblioteca (id ${media.id})` : `portada NO subida: ${media.error}`);

  // Etiquetas cortas que agrupan el tema: la keyword, el público y las
  // secundarias más relevantes.
  const nombresEtiquetas = [
    contenido.primaryKeyword.replace(/\b\w/g, (m) => m.toUpperCase()),
    'empresas',
    'empresario',
    ...(contenido.secondaryKeywords ?? []).slice(0, 2),
  ];
  const etiquetas: number[] = await asegurarEtiquetas(wpCfg, nombresEtiquetas);
  etiquetasAsignadas = etiquetas;
  log(`etiquetas: ${etiquetas.length} · ${nombresEtiquetas.join(', ')}`);

  if (kind === 'nuevo') {
    // Sin esta comprobación, dos corridas del mismo tema crean dos entradas con
    // el mismo slug: WordPress añade -2 a la segunda y quedan duplicadas.
    const existente = await buscarEntradaPorSlug(wpCfg, slug, market.wpPostTypes);
    if (existente && accionSobreExistente(existente.status) === 'omitir') {
      pub = { ok: false, modo: 'nuevo', error: `ya existe una entrada PUBLICADA con el slug «${slug}» (${existente.type} id ${existente.id}); no se crea otra` };
      log(`publicación omitida: ${pub.error}`);
      await avisar(`⚠️ ${marketId.toUpperCase()} · no se creó nada\n\nYa existe una entrada publicada con el slug «${slug}»:\n${existente.link ?? slug}\n\nPara mejorarla, corre con --forzar="${elegida.c.query}".`);
    } else if (existente) {
      // Es una reparación de URL rota, no contenido nuevo: se publica la misma
      // entrada (mismo id, mismo slug) para devolverle el 200 que Google ya
      // indexa. El modo prudente (`draft`) aplica a piezas nuevas.
      log(`la entrada existe como «${existente.status}» (id ${existente.id}): se publica la misma, no se crea otra`);
      const r = await actualizarEntrada(wpCfg, existente.id, {
        titulo: contenido.title,
        html: htmlPublicacion,
        extracto: contenido.metaDescription,
        ...(media.ok && media.id ? { mediaId: media.id } : {}),
        metaTitulo: contenido.title,
        metaDescripcion: contenido.metaDescription,
        estado: 'publish',
        categorias: categoriaPara(marketId, elegida.c.query),
        etiquetas,
      });
      pub = {
        ok: r.ok,
        modo: 'nuevo',
        postId: r.postId ?? existente.id,
        ...(r.link ?? existente.link ? { link: r.link ?? existente.link } : {}),
        ...(r.estado ? { estado: r.estado } : {}),
        ...(r.error ? { error: r.error } : {}),
      };
      log(pub.ok ? `restaurada la URL que estaba en «${existente.status}»` : `publicación FALLÓ: ${pub.error}`);
    } else {
    const r = await escribirPublicacion({
      wpCfg,
      slug,
      postTypes: market.wpPostTypes ?? ['posts'],
      modo: 'nuevo',
      html: htmlPublicacion,
      titulo: contenido.title,
      meta: { title: contenido.title, description: contenido.metaDescription },
      campos: {
        titulo: contenido.title,
        extracto: contenido.metaDescription,
        slug,
        ...(media.ok && media.id ? { mediaId: media.id } : {}),
        metaTitulo: contenido.title,
        metaDescripcion: contenido.metaDescription,
        // El estado lo decide el semáforo (`estadoDestino`), no una bandera:
        // `EDITORIAL_AUTOPUBLICAR_HASTA=NUNCA` (defecto) deja borrador.
        estado: estadoDestino,
        categorias: categoriaPara(marketId, elegida.c.query),
        etiquetas,
      },
      ...(planActual ? { plan: planActual } : {}),
      notificar: avisar,
    });
    pub = {
      ok: r.ok, modo: 'nuevo',
      ...(r.postId ? { postId: r.postId } : {}),
      ...(r.link ? { link: r.link } : {}),
      ...(r.estadoWp ? { estado: r.estadoWp } : {}),
      ...(r.error ? { error: r.error } : {}),
    };
    }
  } else {
    // Una optimización se aplica SIEMPRE sobre la URL publicada, con o sin
    // --borrador: el flag solo afecta al contenido nuevo. La URL no cambia
    // nunca; solo el contenido.
    const live = await fetchLivePost(wpCfg, slug, market.wpPostTypes);
    if (!live) {
      pub = { ok: false, modo: 'intervencion', error: 'no se encontró la entrada publicada para actualizar' };
    } else {
      // Respaldo antes de tocar nada: si algo sale mal, se puede volver.
      const guardado = saveBackup(backupDir(join(ROOT, 'data', 'backups'), slug), live);
      log(`respaldo guardado: ${guardado.html}`);

      // Contrato de preservación: si la propuesta pierde una tabla, una
      // herramienta, una fuente oficial o un bloque desconocido, no se escribe.
      const snap = crearSnapshot({
        postId: live.id,
        url: live.link ?? '',
        slug,
        title: live.title ?? '',
        modifiedGmt: live.modified ?? '',
        html: live.content ?? '',
      });
      // 1) ¿La propuesta respetó el plan? Sin plan válido no se escribe.
      if (planActual) {
        const violaciones = validarPlanCumplido(planActual, snap.activos, inventarioActivos(htmlPublicacion));
        if (violaciones.length > 0) {
          try {
            writeFileSync(join(dir, 'plan-incumplido.json'), JSON.stringify({ violaciones, plan: planActual }, null, 2));
          } catch {
            /* la evidencia no cambia el bloqueo */
          }
          for (const v of violaciones.slice(0, 6)) log(`   ✖ ${v.codigo} · ${v.detalle}`);
          const borrados = violaciones.filter((v) => v.codigo === 'ASSET_REMOVAL_BLOCKED');
          const tipos = [...new Set(borrados.map((v) => v.detalle.split(' ')[1] ?? ''))].filter(Boolean);
          const queja =
            borrados.length > 0
              ? `PLAN_VIOLATION: el borrador eliminó ${borrados.length} bloque(s) protegidos (${tipos.slice(0, 4).join(', ')}). La reescritura reemplazó el cuerpo en vez de reescribirlo. No se escribió nada.`
              : `PLAN_VIOLATION: ${violaciones.length} bloqueo(s) del plan. No se escribió nada.`;
          await fallar('publicación', new Error(queja));
        }
        log(`plan cumplido: ${planActual.preserveExactly.length} protegido(s) intacto(s)`);
      }

      const gate = gateRegresion(snap.activos, inventarioActivos(htmlPublicacion));
      log(`preservación: ${gate.conservados} activo(s) conservado(s) · ${gate.eliminados} eliminado(s)`);
      if (gate.bloqueado) {
        try {
          writeFileSync(join(dir, 'regresion.json'), JSON.stringify({ gate, activosAntes: snap.activos }, null, 2));
        } catch {
          /* el bloqueo no depende de poder guardar el informe */
        }
        for (const b of gate.bloqueos.slice(0, 8)) log(`   ✖ ${b.codigo} · ${b.tipo} · ${b.detalle}`);
        await fallar(
          'publicación',
          new Error(`regresión editorial: ${[...new Set(gate.bloqueos.map((b) => b.codigo))].join(', ')}. No se escribió nada; el borrador y el diff quedan en ${dir}.`),
        );
      }
      const r = await escribirPublicacion({
        wpCfg,
        slug,
        postTypes: market.wpPostTypes ?? ['posts'],
        modo: 'intervencion',
        live: {
          postId: live.id,
          url: live.link ?? '',
          slug,
          status: live.status ?? 'publish',
          title: live.title ?? '',
          html: live.content ?? '',
          modifiedGmt: live.modified ?? '',
        },
        html: htmlPublicacion,
        titulo: contenido.title,
        meta: { title: contenido.title, description: contenido.metaDescription },
        campos: {
          titulo: contenido.title,
          extracto: contenido.metaDescription,
          ...(media.ok && media.id ? { mediaId: media.id } : {}),
          metaTitulo: contenido.title,
          metaDescripcion: contenido.metaDescription,
          categorias: categoriaPara(marketId, elegida.c.query),
          etiquetas,
        },
        ...(planActual ? { plan: planActual } : {}),
        notificar: avisar,
      });
      pub = {
        ok: r.ok, modo: 'intervencion',
        ...(r.postId ? { postId: r.postId } : {}),
        ...(r.link ? { link: r.link } : {}),
        // Estado leído de WordPress tras el postflight, no supuesto.
        ...(r.estadoWp ? { estado: r.estadoWp } : {}),
        ...(r.error ? { error: r.error } : {}),
      };
    }
  }
log(pub.ok ? `${pub.estado === 'draft' ? 'BORRADOR creado' : 'publicado'}: ${pub.link ?? `id ${pub.postId}`}` : `publicación FALLÓ: ${pub.error}`);

  // Rank Math por su ruta propia: la de WordPress ignora estos campos.
  if (pub.ok && pub.postId) {
    const meta = await guardarMetaSeo(wpCfg, pub.postId, {
      titulo: contenido.title,
      descripcion: contenido.metaDescription,
      keyword: contenido.primaryKeyword,
    });
    log(meta.ok
      ? 'Rank Math: meta título, meta descripción y keyword foco guardados'
      : `Rank Math: NO se guardó — ${meta.error}`);
    metaSeoOk = meta.ok;
  } else if (pub.ok) {
    // Sin id no hay Rank Math posible: el artículo se publica con el snippet por
    // defecto y en el editor los campos quedan vacíos (Panamá, CUFE, 6-nov).
    // Antes esto solo se veía abriendo la entrada; ahora se dice.
    log('Rank Math: NO se escribió — la publicación no devolvió el id de la entrada');
    metaSeoOk = false;
    await avisar(
      [
        `⚠️ ${marketId.toUpperCase()} · publicado sin Rank Math`,
        '',
        `${contenido.title}`,
        ...(pub.link ? [pub.link] : []),
        '',
        'La entrada se creó pero no llegó su id, así que la keyword foco y la meta quedaron vacías en el editor.',
        `Repáralo con: node scripts/reparar-rankmath.ts --market=${marketId} --slug=${slug}`,
      ].join(String.fromCharCode(10)),
    );
  }

  // Postflight de verdad: se abre la URL pública como un visitante y se compara
  // con lo que el agente cree haber publicado. Va después de Rank Math porque es
  // Rank Math quien escribe el título SEO y la meta descripción: comprobarlo
  // antes sería comprobar el estado anterior.
  if (pub.ok && (pub.estado ?? 'publish') === 'publish' && pub.link && !offline) {
    revisionPublicada = await verificarPaginaPublicada({
      url: pub.link,
      esperado: {
        titulo: contenido.title,
        metaDescription: contenido.metaDescription,
        ...(contenido.h1 ? { h1: contenido.h1 } : {}),
      },
    });
    if (revisionPublicada.ok) {
      log(`postflight de la URL: ok · ${revisionPublicada.visto.palabras.toLocaleString('es-MX')} palabras visibles`);
    } else {
      log(`postflight de la URL: ${revisionPublicada.errores.join(' · ')}`);
    }
    if (revisionPublicada.avisos.length > 0) log(`  avisos: ${revisionPublicada.avisos.join(' · ')}`);
  }
}

job = touch(job, evaluacion.ok && render.ok ? 'validado' : 'con_bloqueos', {
  status: evaluacion.ok && render.ok ? 'hecho' : 'fallido',
  decision: elegida.decision,
  reason: elegida.motivo,
  result: {
    slug,
    propuesta: dir,
    funnel: elegida.funnel,
    bucket: elegida.bucket,
    sinFuenteVerificada: sinFuente,
    palabras: evaluacion.tecnica.metrics.words,
    tokens: uso,
    publicacion: pub,
    ...(revisionPublicada
      ? {
          postflightUrl: {
            ok: revisionPublicada.ok,
            estadoHttp: revisionPublicada.estadoHttp,
            errores: revisionPublicada.errores,
            avisos: revisionPublicada.avisos,
            palabrasVisibles: revisionPublicada.visto.palabras,
          },
        }
      : {}),
    validacion: evaluacion.ok,
    errores: evaluacion.errores,
    infografia: render.ok ? 'ok' : render.error,
    bloqueos,
  },
  evidence: {
    ...(job.evidence ?? {}),
    impresionesGsc: elegida.c.impressions,
    ctrGsc: Number(elegida.c.ctr.toFixed(4)),
    volumen: elegida.volumen,
    veredictoCobertura: elegida.veredicto,
  },
}, new Date());
state.jobs[job.id] = job;
saveState(STATE_PATH, state);

log(`trabajo: ${job.status} (paso «${job.step}»)`);
log(`propuesta: ${dir}`);
log('');
log('resumen de estado: ' + Object.entries(summary(state)).map(([k, v]) => `${k}=${v}`).join('  '));
log('');
log('Escrituras en WordPress: ' + (pub ? (pub.ok ? `publicado (${pub.link ?? 'id ' + pub.postId})` : `NO publicado — ${pub.error}`) : 'ninguna'));

// El aviso final es la única superficie que se ve: dice qué se hizo, sobre qué
// URL, con qué compuertas y qué quedó. Antes mezclaba «decisión», «funnel» y
// «forma» en una línea y no había forma de saber si el cambio estaba en vivo.
const resultadoPublicacion: 'publicado' | 'borrador' | 'sin-cambios' | 'fallo' = pub
  ? pub.ok
    ? pub.estado === 'draft'
      ? 'borrador'
      : 'publicado'
    : 'fallo'
  : 'sin-cambios';
const perfilElegido = decision.url ? perfiles.find((p) => normalizarUrl(p.url) === normalizarUrl(decision.url as string)) : undefined;
const seoChequeos = evaluacion.seo?.chequeos ?? [];
const compuertasCriticas = [
  evaluacion.integridad.ok,
  evaluacion.errores.length === 0,
  evaluacion.completitud.aprobado,
  (evaluacion.seo?.porcentaje ?? 100) >= 70,
  research.verified.length > 0,
];
const compuertasImportantes = [...seoChequeos.map((c) => c.ok), evaluacion.avisos.length === 0];
const categorias = categoriaPara(marketId, elegida.c.query);

await avisar(
  avisoTrabajo({
    ...(propuestaLead ? { herramientaPropuesta: propuestaLead } : {}),
    ...(revisionPublicada
      ? {
          postflight: {
            ok: revisionPublicada.ok,
            estadoHttp: revisionPublicada.estadoHttp,
            errores: revisionPublicada.errores,
            avisos: revisionPublicada.avisos,
          },
        }
      : {}),
    mercado: marketId,
    resultado: resultadoPublicacion,
    esNuevo: kind === 'nuevo',
    ...(resultadoPublicacion === 'borrador'
      ? {
          motivoBorrador:
            AUTOPUBLICAR_HASTA === 'NUNCA'
              ? `autopublicación apagada (EDITORIAL_AUTOPUBLICAR_HASTA=NUNCA) · semáforo ${semaforoArticulo} · ${compuertasCriticas.filter(Boolean).length}/${compuertasCriticas.length} compuertas críticas`
              : `semáforo ${semaforoArticulo} por debajo del umbral ${AUTOPUBLICAR_HASTA}`,
        }
      : {}),
    titulo: contenido.title,
    slug,
    url: pub?.ok ? (pub.link ?? `${baseUrl}${slug}/`) : (decision.url ?? null),
    editUrl: pub?.postId ? `https://${market.host}/wp-admin/post.php?post=${pub.postId}&action=edit` : null,
    alcance,
    cambio: cambioMinimo,
    porque: {
      cola: [elegida.funnel, kind === 'nuevo' ? 'artículo nuevo' : 'actualización', elegida.decision].filter(Boolean).join(' · '),
      consulta: elegida.c.query,
      impresiones: elegida.c.impressions ?? 0,
      ctr: elegida.c.ctr ?? 0,
      posicion: elegida.c.position ?? 0,
      // Un artículo nuevo no tiene perfil propio todavía: antes se metían sus
      // impresiones en el campo «potencial», y el aviso acababa anunciando
      // «potencial ≈ 48,226 clics/mes» con CTR 0,09 % (≈480 clics reales). El
      // potencial se calcula con la evidencia de la consulta o no se anuncia.
      potencial: perfilElegido
        ? potencialDePagina(perfilElegido)
        : (elegida.c.impressions ?? 0) > 0 && (elegida.c.clicks ?? -1) >= 0
          ? potencialClics({
              clics: elegida.c.clicks ?? 0,
              impresiones: elegida.c.impressions ?? 0,
              ctr: elegida.c.ctr ?? 0,
              posicion: elegida.c.position ?? 0,
            })
          : 0,
      motivo: [elegida.motivo ?? '', lecturasSerp.get(elegida.c.query) ?? ''].filter(Boolean).join(' · '),
    },
    calidad: {
      criticos: { pasan: compuertasCriticas.filter(Boolean).length, total: compuertasCriticas.length },
      importantes: { pasan: compuertasImportantes.filter(Boolean).length, total: compuertasImportantes.length },
      seo: evaluacion.seo?.total ?? null,
      aeo: evaluacion.aeo?.aeoStructural ?? null,
      palabras: evaluacion.tecnica.metrics.words,
      faqs: evaluacion.forma?.metrics.faqs ?? 0,
    },
    fuentes: [...new Set(research.verified.map((f) => f.institution).filter(Boolean))],
    datos:
      [
        ahrefsCorrida.llamadas > 0
          ? `Ahrefs: ${ahrefsCorrida.llamadas} llamada(s) · ${ahrefsCorrida.filas} fila(s) · ≈${ahrefsCorrida.unidades.toLocaleString('es-MX')} unidades · hoy ${(ahrefsEstado.porDia[now.toISOString().slice(0, 10)]?.unidades ?? 0).toLocaleString('es-MX')}/${topeAhrefs.dia.toLocaleString('es-MX')}`
          : null,
        afirmacionesAviso,
      ]
        .filter(Boolean)
        .join(' · ') || null,
    rankMath: {
      escrito: metaSeoOk === true,
      titulo: contenido.title,
      descripcion: contenido.metaDescription,
      keyword: contenido.primaryKeyword,
    },
    etiquetas: etiquetasAsignadas,
    categoria: categorias.length > 0 ? `id ${categorias.join(', ')}` : null,
    error: pub?.error ?? null,
    tokens: uso,
    tarea: job.id,
    cuando: new Date(),
    pipeline: `pipeline IE ${marketId.toUpperCase()}`,
  }),
);
