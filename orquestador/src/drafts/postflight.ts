/**
 * Postflight: después de escribir se vuelve a leer la entrada y se comprueba
 * que lo publicado es lo previsto y que sobrevivieron los activos protegidos.
 */

import { inventarioActivos, type Activo } from './preservacion.ts';

export type ResultadoPostflight = {
  ok: boolean;
  codigo?: 'POSTFLIGHT_FAILED' | 'CONCURRENT_MODIFICATION';
  errores: string[];
  hashPublicado: string;
  activosPublicados: Activo[];
};

const texto = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function verificarPostflight(e: {
  antes: { html: string; slug: string; title: string };
  propuesta: { html: string; slug: string; title: string };
  publicado: { html: string; slug: string; title: string };
}): ResultadoPostflight {
  const errores: string[] = [];
  const activosPublicados = inventarioActivos(e.publicado.html);

  // 1. El slug no puede haber cambiado.
  if (e.publicado.slug !== e.antes.slug) {
    errores.push(`el slug cambió: ${e.antes.slug} → ${e.publicado.slug}`);
    return { ok: false, codigo: 'CONCURRENT_MODIFICATION', errores, hashPublicado: '', activosPublicados };
  }

  // 2. Lo publicado tiene que parecerse a lo propuesto, no a otra cosa.
  const normal = (s: string): string => texto(s).toLowerCase();
  if (normal(e.publicado.html).slice(0, 400) !== normal(e.propuesta.html).slice(0, 400)) {
    errores.push('lo publicado no coincide con la propuesta en su apertura: pudo haber otra escritura');
  }

  // 3. Los activos protegidos del BEFORE deben seguir ahí.
  const activosAntes = inventarioActivos(e.antes.html);
  const idsDespues = new Set(activosPublicados.map((a) => a.assetId));
  for (const a of activosAntes) {
    if (a.politica === 'PROTECTED' || a.politica === 'UNKNOWN_PROTECTED') {
      if (!idsDespues.has(a.assetId)) errores.push(`se perdió ${a.tipo.toLowerCase()}: ${a.muestra.slice(0, 50)}`);
    }
  }

  // 4. Título no vacío y sin placeholders.
  if (e.publicado.title.trim().length < 15) errores.push('título publicado demasiado corto o vacío');
  // El marcador «TODO» va sin la opción `i` y se busca en el texto visible: con
  // /TODO/i cualquier artículo en español que dijera «todo» fallaba el postflight
  // y la entrada se restauraba. Caso real: VE «rif de emprendedores», 24-11-2026.
  const textoVisible = e.publicado.html.replace(/<[^>]+>/g, ' ');
  const marcador =
    /lorem ipsum|placeholder/i.test(textoVisible) ||
    /\bTODO\b/.test(textoVisible) ||
    /\{\{[^}]*\}\}/.test(textoVisible);
  if (marcador) {
    errores.push('quedó un placeholder en el contenido');
  }

  return {
    ok: errores.length === 0,
    ...(errores.length > 0 ? { codigo: 'POSTFLIGHT_FAILED' as const } : {}),
    errores,
    hashPublicado: String(activosPublicados.length),
    activosPublicados,
  };
}
