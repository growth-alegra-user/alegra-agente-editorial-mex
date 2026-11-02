/**
 * Integridad del HTML antes de publicar.
 *
 * Un artículo cortado o con bloques sin cerrar deja el tema roto en el sitio:
 * el CSS del componente se escapa y arrastra el resto de la página. Mejor no
 * publicar y decirlo.
 */

const PAREJAS: Array<[string, string]> = [
  ['div', 'div'],
  ['section', 'section'],
  ['table', 'table'],
  ['tr', 'tr'],
  ['td', 'td'],
  ['th', 'th'],
  ['ul', 'ul'],
  ['ol', 'ol'],
  ['li', 'li'],
  ['figure', 'figure'],
  ['p', 'p'],
];

export type IntegridadHtml = { ok: boolean; problemas: string[] };

export function revisarHtml(html: string): IntegridadHtml {
  const problemas: string[] = [];

  if (!html || html.trim().length < 400) {
    problemas.push('el contenido es demasiado corto: parece cortado');
    return { ok: false, problemas };
  }

  // Un '<' después del último '>' significa una etiqueta abierta a medias.
  const ultimoCierre = html.lastIndexOf('>');
  const ultimaApertura = html.lastIndexOf('<');
  if (ultimaApertura > ultimoCierre) {
    problemas.push(`el HTML termina dentro de una etiqueta: «${html.slice(ultimaApertura, ultimaApertura + 60)}»`);
  }

  for (const [abre, cierra] of PAREJAS) {
    const abreN = (html.match(new RegExp(`<${abre}(\\s|>)`, 'gi')) ?? []).length;
    const cierraN = (html.match(new RegExp(`</${abre}>`, 'gi')) ?? []).length;
    if (abreN !== cierraN) {
      problemas.push(`«${abre}» desbalanceado: ${abreN} abiertos, ${cierraN} cerrados`);
    }
  }

  // Restos de plantilla o marcas del modelo que no deben llegar al sitio.
  if (/\[\[|\{\{|```/.test(html)) {
    problemas.push('quedaron marcas de plantilla o bloques de código en el contenido');
  }
  if (/null|undefined/.test(html)) {
    problemas.push('quedaron valores vacíos («null»/«undefined») en el contenido');
  }

  return { ok: problemas.length === 0, problemas };
}
