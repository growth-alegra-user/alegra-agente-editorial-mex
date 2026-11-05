/**
 * Terminología del país.
 *
 * Un modelo entrenado sobre todo con contenido mexicano escribe «CFDI» y «SAT»
 * en un artículo de Panamá aunque el prompt diga «Panamá»: es el error más
 * probable de todo el pipeline y el más caro, porque el lector panameño lo nota
 * en la primera línea. Aquí vive la lista de lo que sí y lo que nunca, para el
 * prompt y para la puerta que lo comprueba.
 */

export type Terminologia = {
  /** Cómo se llama cada cosa en este país. */
  usar: string[];
  /** Términos de otros mercados que no pueden aparecer. */
  nunca: string[];
};

/** Sin acentos, sin mayúsculas: «situación» y «situacion» son lo mismo. */
const plano = (t: string): string =>
  t
    .toLowerCase()
    .normalize('NFD')
    .split('')
    .map((c) => {
      const code = c.charCodeAt(0);
      return code >= 0x300 && code <= 0x36f ? '' : c;
    })
    .join('');

const escapar = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Términos ajenos presentes en el HTML. Se busca por palabra completa para que
 * «SAT» no salte dentro de «satélite» ni «RIF» dentro de «tarifa».
 */
export function terminosAjenos(html: string, nunca: string[]): string[] {
  const texto = plano(html.replace(/<[^>]+>/g, ' '));
  return nunca.filter((t) => {
    const buscado = plano(t).trim();
    if (buscado === '') return false;
    return new RegExp(`(^|[^a-z0-9])${escapar(buscado)}([^a-z0-9]|$)`, 'i').test(texto);
  });
}

/** Bloque de prompt con la terminología obligatoria del mercado. */
export function bloqueTerminologia(t: Terminologia | undefined, pais: string): string {
  if (!t || (t.usar.length === 0 && t.nunca.length === 0)) return '';
  const lineas = [`TERMINOLOGÍA DE ${pais.toUpperCase()} (obligatoria, se comprueba)`];
  if (t.usar.length > 0) lineas.push(`- Usa estos términos: ${t.usar.join(' · ')}.`);
  if (t.nunca.length > 0) {
    lineas.push(`- PROHIBIDO: ${t.nunca.join(', ')}. Son de otro país: si los usas, el artículo se rechaza.`);
  }
  return lineas.join('\n');
}
