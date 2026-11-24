/**
 * Tildes y nombres propios en lo que se indexa.
 *
 * Caso real: el agente publicó «Errores en tu catalogo de cuentas sat que
 * complican el cierre contable». El control de calidad dio 5/5 críticos porque
 * nadie miraba la ortografía del título, y quedó un título peor que el anterior:
 * sin tilde y con la sigla del SAT en minúscula.
 *
 * Solo se revisan palabras que **siempre** llevan tilde y siglas que siempre van
 * en mayúsculas. Las ambiguas («esta/está», «mas/más», «solo/sólo», «el/él») se
 * quedan fuera a propósito: marcarlas convertiría la puerta en ruido y el
 * redactor aprendería a ignorarla.
 */

export type AvisoTilde = {
  /** Cómo está escrito en el texto. */
  palabra: string;
  /** Cómo debería escribirse. */
  sugerencia: string;
  /** Dónde se encontró: «título SEO», «H1», «meta descripción», «cuerpo». */
  donde: string;
};

/** Palabras que pierden la tilde con frecuencia al escribir rápido. */
const CON_TILDE: Record<string, string> = {
  informacion: 'información',
  declaracion: 'declaración',
  obligacion: 'obligación',
  facturacion: 'facturación',
  tributacion: 'tributación',
  deduccion: 'deducción',
  retencion: 'retención',
  percepcion: 'percepción',
  devolucion: 'devolución',
  cancelacion: 'cancelación',
  compensacion: 'compensación',
  actualizacion: 'actualización',
  verificacion: 'verificación',
  revision: 'revisión',
  sancion: 'sanción',
  infraccion: 'infracción',
  prescripcion: 'prescripción',
  notificacion: 'notificación',
  presentacion: 'presentación',
  aplicacion: 'aplicación',
  operacion: 'operación',
  transaccion: 'transacción',
  exencion: 'exención',
  excepcion: 'excepción',
  documentacion: 'documentación',
  contaduria: 'contaduría',
  auditoria: 'auditoría',
  tesoreria: 'tesorería',
  asesoria: 'asesoría',
  categoria: 'categoría',
  economia: 'economía',
  energia: 'energía',
  garantia: 'garantía',
  compania: 'compañía',
  mayoria: 'mayoría',
  minoria: 'minoría',
  catalogo: 'catálogo',
  codigo: 'código',
  articulo: 'artículo',
  articulos: 'artículos',
  parrafo: 'párrafo',
  fraccion: 'fracción',
  numero: 'número',
  maximo: 'máximo',
  minimo: 'mínimo',
  limite: 'límite',
  regimen: 'régimen',
  nomina: 'nómina',
  poliza: 'póliza',
  polizas: 'pólizas',
  calculo: 'cálculo',
  credito: 'crédito',
  debito: 'débito',
  tramite: 'trámite',
  tramites: 'trámites',
  basico: 'básico',
  practico: 'práctico',
  tecnico: 'técnico',
  juridico: 'jurídico',
  publico: 'público',
  unico: 'único',
  tipico: 'típico',
  automatico: 'automático',
  electronico: 'electrónico',
  electronica: 'electrónica',
  informatico: 'informático',
  historico: 'histórico',
  estadistico: 'estadístico',
  tambien: 'también',
  ademas: 'además',
  despues: 'después',
  segun: 'según',
  dia: 'día',
  dias: 'días',
  anos: 'años',
  pequena: 'pequeña',
  pequenas: 'pequeñas',
  pequeno: 'pequeño',
  pequenos: 'pequeños',
};

/** Siglas que siempre van en mayúsculas, en cualquier mercado. */
const SIGLAS = [
  'sat', 'dof', 'imss', 'infonavit', 'isr', 'iva', 'ieps', 'cfdi', 'diot', 'ptu', 'rfc',
  'rif', 'seniat', 'dgi', 'css', 'banxico', 'inec', 'shcp', 'bce',
];

const norm = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Texto visible: fuera etiquetas, URLs y bloques de código. */
const visible = (html: string): string =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ');

export function revisarTildes(texto: string, donde = 'texto'): AvisoTilde[] {
  if (!texto) return [];
  const limpio = visible(texto);
  const avisos: AvisoTilde[] = [];
  const vistos = new Set<string>();

  for (const bruto of limpio.split(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+/)) {
    if (!bruto) continue;
    const clave = norm(bruto);
    if (!clave || vistos.has(clave)) continue;

    const conTilde = CON_TILDE[clave];
    // Solo se marca si está escrito sin tilde: «información» no es un error.
    if (conTilde && bruto === clave) {
      avisos.push({ palabra: bruto, sugerencia: conTilde, donde });
      vistos.add(clave);
      continue;
    }
    if (SIGLAS.includes(clave) && bruto === clave) {
      avisos.push({ palabra: bruto, sugerencia: bruto.toUpperCase(), donde });
      vistos.add(clave);
    }
  }
  return avisos;
}

/** Resumen legible para el mensaje de la puerta. */
export function describirAvisos(avisos: AvisoTilde[]): string {
  return avisos
    .slice(0, 6)
    .map((a) => `${a.donde}: «${a.palabra}» debería ser «${a.sugerencia}»`)
    .join(' · ');
}
