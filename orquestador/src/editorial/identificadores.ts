/**
 * Cada país llama distinto a su identificador fiscal, y el agente no lo sabía.
 *
 * En Colombia y México es RFC, en Panamá es RUC y en Venezuela es RIF. La corrida
 * del 27-11 puso a Panamá a escribir un artículo sobre «consultar rfc» porque la
 * consulta venía de México y nadie comprobó que en Panamá no existe el RFC.
 *
 * Aquí se detecta el identificador ajeno y se traduce al del mercado antes de
 * gastar un token. Si el término local tampoco tiene demanda, el tema se descarta:
 * mejor no publicar que publicar sobre un impuesto que no existe.
 */

export type Identificador = {
  /** Identificador correcto del mercado. */
  local: string;
  /** Cómo se escribe en la consulta y en el texto. */
  ajenos: string[];
};

const POR_MERCADO: Record<string, Identificador> = {
  mx: { local: 'rfc', ajenos: ['ruc', 'rif', 'cuit', 'nif', 'cnpj', 'rut'] },
  pa: { local: 'ruc', ajenos: ['rfc', 'rif', 'cuit', 'nif', 'cnpj', 'rut'] },
  ve: { local: 'rif', ajenos: ['rfc', 'ruc', 'cuit', 'nif', 'cnpj', 'rut'] },
};

export function identificadorDe(mercado: string): Identificador | null {
  return POR_MERCADO[mercado.toLowerCase()] ?? null;
}

/**
 * Devuelve la consulta con el identificador del mercado. `ajeno` dice qué término
 * había y `cambiado` si hubo sustitución.
 */
export function corregirIdentificador(
  consulta: string,
  mercado: string,
): { consulta: string; ajeno: string | null; cambiado: boolean } {
  const id = identificadorDe(mercado);
  if (!id) return { consulta, ajeno: null, cambiado: false };

  let salida = consulta;
  let ajeno: string | null = null;
  for (const termino of id.ajenos) {
    const re = new RegExp(`\\b${termino}\\b`, 'gi');
    if (re.test(salida)) {
      ajeno = termino.toLowerCase();
      salida = salida.replace(re, id.local);
      break;
    }
  }
  return { consulta: salida, ajeno, cambiado: salida !== consulta };
}

/** Línea para el aviso, cuando hubo corrección. */
export function explicarCorreccion(ajeno: string, mercado: string): string {
  const id = identificadorDe(mercado);
  const pais = mercado.toUpperCase();
  return `«${ajeno.toUpperCase()}» no existe en ${pais}: allí el identificador es ${id?.local.toUpperCase() ?? '—'}. Se trabaja con el término local.`;
}
