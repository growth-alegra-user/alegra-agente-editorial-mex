/**
 * Foto de portada generada con `alegra-image` (el modelo de imágenes del
 * gateway de Alegra, misma clave que el texto).
 *
 * Reglas del equipo: la portada NUNCA lleva letras, logos ni capturas de
 * pantalla. Es una escena real de negocio —empresario, local, oficina, tienda—
 * relacionada con el tema, y con espacio libre para que el título respire.
 */
import { writeFileSync } from 'node:fs';

import { guardedFetch } from '../connectors/guard.ts';

export type FotoPortada = { ok: boolean; ruta?: string; prompt?: string; error?: string };

export const MODELO_IMAGEN = 'alegra-image';

type Ctx = { titulo: string; tema: string; pais: string; industria?: string };

/**
 * Traduce el tema a una escena concreta. El modelo de imagen entiende mejor
 * una situación que una palabra clave: «dueña de ferretería revisando
 * facturas» rinde más que «facturación».
 */
export function construirPrompt(c: Ctx): string {
  const escena = escenaPara(c.tema);
  return [
    'Fotografía editorial hiperrealista, cámara profesional, luz natural suave,',
    'profundidad de campo corta, tonos cálidos y limpios.',
    `Escena: ${escena} en ${c.pais}.`,
    'Personas latinoamericanas reales, ropa de trabajo cotidiana, gestos naturales.',
    'Composición horizontal con aire libre a la izquierda para titular.',
    'PROHIBIDO: texto, letras, números, logotipos, marcas de agua, banderas,',
    'escudos, símbolos patrios, interfaces, pantallas con datos, collages,',
    'ilustración, caricatura, estilo 3D.',
  ].join(' ');
}

function escenaPara(tema: string): string {
  const t = tema.toLowerCase();
  if (/factur|cfdi|cufe|comprobante|electron/.test(t)) {
    return 'una empresaria revisando facturas en la pantalla de su computadora en una oficina pequeña';
  }
  if (/impuesto|tribut|iva|renta|sat|dgi|seniat|declarac/.test(t)) {
    return 'un empresario ordenando documentos fiscales en un escritorio de madera';
  }
  if (/contab|libro|balance|estado de resultado/.test(t)) {
    return 'una contadora y el dueño de un negocio revisando cuentas juntos frente a una laptop';
  }
  if (/nomina|salario|empleo|trabajador|laboral/.test(t)) {
    return 'el dueño de una empresa conversando con dos empleados en el área de trabajo';
  }
  if (/inventario|stock|almac|bodega/.test(t)) {
    return 'un dueño de negocio con una tablet revisando inventario entre estanterías de bodega';
  }
  if (/venta|cliente|cobrar|cartera/.test(t)) {
    return 'un comerciante atendiendo a un cliente en el mostrador de su tienda';
  }
  return 'un empresario trabajando en su oficina con una laptop y documentos';
}

export async function generarFotoPortada(
  ctx: Ctx,
  salida: string,
  cfg: { baseUrl: string; apiKey: string },
): Promise<FotoPortada> {
  const prompt = construirPrompt(ctx);
  try {
    // LITELLM_BASE_URL ya termina en /v1: concatenar otro /v1 daba 404 con la
    // ruta duplicada y la portada caía en la gráfica con texto.
    const base = cfg.baseUrl.replace(/\/+$/, '');
    const url = /\/v1$/.test(base) ? `${base}/images/generations` : `${base}/v1/images/generations`;
    const res = await guardedFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODELO_IMAGEN, prompt, size: '1536x1024', n: 1 }),
    });
    const texto = await res.text();
    if (!res.ok) return { ok: false, prompt, error: `imagen ${res.status}: ${texto.slice(0, 200)}` };

    const j = JSON.parse(texto) as { data?: Array<{ b64_json?: string }> };
    const b64 = j.data?.[0]?.b64_json;
    if (!b64) return { ok: false, prompt, error: 'el modelo no devolvió la imagen en base64' };

    writeFileSync(salida, Buffer.from(b64, 'base64'));
    return { ok: true, ruta: salida, prompt };
  } catch (err) {
    return { ok: false, prompt, error: `imagen: ${(err as Error).message}` };
  }
}
