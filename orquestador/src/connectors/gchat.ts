/**
 * Publicación en Google Chat mediante webhook entrante.
 *
 * Un webhook de Chat tiene límite de tamaño por mensaje, así que los textos
 * largos se parten en bloques sin cortar a mitad de una línea.
 */

import { guardedFetch } from './guard.ts';

export const MAX_CHARS = 3800;

export type ChatPostResult = {
  ok: boolean;
  /** Nombre del espacio y del mensaje devueltos por Chat, para poder verificar. */
  spaceName?: string;
  spaceDisplayName?: string;
  messageName?: string;
  error?: string;
  httpStatus?: number;
};

/** Parte un texto largo en trozos que respeten párrafos. */
export function splitForChat(text: string, max = MAX_CHARS): string[] {
  if (text.length <= max) return [text];

  // 1) Todo trozo atómico debe caber por sí solo: los párrafos gigantes se
  //    cortan en rebanadas duras para que nada supere el límite.
  const piezas: string[] = [];
  for (const parrafo of text.split(/\n\n/)) {
    if (parrafo.length <= max) {
      piezas.push(parrafo);
      continue;
    }
    for (let i = 0; i < parrafo.length; i += max) piezas.push(parrafo.slice(i, i + max));
  }

  // 2) Se agrupan codiciosamente para no gastar un mensaje por párrafo.
  const chunks: string[] = [];
  let actual = '';
  for (const pieza of piezas) {
    const candidato = actual === '' ? pieza : `${actual}\n\n${pieza}`;
    if (candidato.length <= max) {
      actual = candidato;
    } else {
      if (actual !== '') chunks.push(actual);
      actual = pieza;
    }
  }
  if (actual !== '') chunks.push(actual);
  return chunks;
}

type ChatResponse = {
  name?: string;
  space?: { name?: string; displayName?: string };
  error?: { message?: string; status?: string };
};

async function post(payload: unknown, webhookUrl: string): Promise<ChatPostResult> {
  // Los webhooks de Chat limitan la frecuencia (≈1 mensaje/segundo por espacio).
  // Un brief largo son varios mensajes seguidos: hay que reintentar el 429.
  const intentos = 3;
  let lastError = '';
  let lastStatus = 0;

  for (let i = 0; i < intentos; i += 1) {
    const res = await guardedFetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload),
    });

    const text = await res.text();

    if (res.ok) {
      try {
        const j = JSON.parse(text) as ChatResponse;
        return {
          ok: true,
          ...(j.name ? { messageName: j.name } : {}),
          ...(j.space?.name ? { spaceName: j.space.name } : {}),
          ...(j.space?.displayName ? { spaceDisplayName: j.space.displayName } : {}),
        };
      } catch {
        return { ok: true };
      }
    }

    lastError = text.slice(0, 300);
    lastStatus = res.status;

    const reintentable = res.status === 429 || res.status >= 500;
    if (!reintentable || i === intentos - 1) break;
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }

  return { ok: false, error: lastError, httpStatus: lastStatus };
}

/** Mensaje de texto plano, partido si hace falta. */
export async function postText(webhookUrl: string, text: string): Promise<ChatPostResult[]> {
  const out: ChatPostResult[] = [];
  for (const chunk of splitForChat(text)) {
    out.push(await post({ text: chunk }, webhookUrl));
  }
  return out;
}

export type CardSection = { header: string; lines: string[]; button?: { text: string; url: string } };

/** Tarjeta con encabezado y secciones. Devuelve el resultado del envío. */
export async function postCard(
  webhookUrl: string,
  opts: { title: string; subtitle: string; sections: CardSection[]; footer?: string },
): Promise<ChatPostResult> {
  const widgets: unknown[] = [];
  for (const s of opts.sections) {
    widgets.push({ textParagraph: { text: `<b>${escapeHtml(s.header)}</b>` } });
    widgets.push({ textParagraph: { text: s.lines.map(escapeHtml).join('<br>') } });
    if (s.button) {
      widgets.push({
        buttonList: { buttons: [{ text: s.button.text, onClick: { openLink: { url: s.button.url } } }] },
      });
    }
  }

  if (opts.footer) {
    widgets.push({ textParagraph: { text: `<i>${escapeHtml(opts.footer)}</i>` } });
  }

  return post(
    {
      cardsV2: [
        {
          cardId: 'alerta-seo',
          card: {
            header: { title: opts.title, subtitle: opts.subtitle },
            sections: [{ widgets }],
          },
        },
      ],
    },
    webhookUrl,
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
