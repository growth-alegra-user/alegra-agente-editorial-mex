/**
 * Servicio mínimo de aprobación.
 *
 * No publica nada ni toca WordPress: solo registra que una persona aprobó o
 * descartó una intervención concreta. La ejecución posterior lee ese registro.
 *
 * Sin dependencias: `node:http`. Cuando llegue la API Fastify del stack, estas
 * dos rutas se montan igual; el contrato (token firmado + registro append-only)
 * es lo que importa.
 */

import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { verifyToken, TokenError, type ApprovalPayload } from './tokens.ts';
import { recordApproval, decisionFor, pendingEntry, pendingToken, type Decision, type PendingEntry } from './store.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';

/** Todas las entradas del registro de pendientes (la última por nonce). */
function readFileSyncOrEmpty(path: string): PendingEntry[] {
  if (!existsSync(path)) return [];
  const porNonce = new Map<string, PendingEntry>();
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      const e = JSON.parse(line) as PendingEntry;
      porNonce.set(e.nonce, e);
    } catch {
      /* línea corrupta: se ignora */
    }
  }
  return [...porNonce.values()];
}

export type ApprovalServerOptions = {
  secret: string;
  logPath: string;
  /** Registro de propuestas pendientes (nonce → token firmado). */
  pendingPath: string;
  /** Carpeta de borradores: si existe el HTML, se revisa en la misma página. */
  draftsDir?: string;
  port: number;
  /** Firma visible en la página, para que se sepa quién decidió. */
  defaultActor?: string;
};

const CSS = `
  :root { color-scheme: light dark; }
  body { font: 16px/1.55 -apple-system, system-ui, "Segoe UI", sans-serif; margin: 0; padding: 28px 20px; max-width: 720px; margin-inline: auto; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .sub { color: #6b7280; font-size: 14px; margin-bottom: 22px; }
  .box { border: 1px solid #d1d5db; border-radius: 10px; padding: 16px; margin: 16px 0; }
  .k { color: #6b7280; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
  .v { font-weight: 600; word-break: break-all; }
  .url { font-family: ui-monospace, Menlo, monospace; font-size: 14px; }
  form { display: inline; }
  button { font: inherit; padding: 11px 20px; border-radius: 8px; border: 1px solid #111; cursor: pointer; }
  .ok { background: #111; color: #fff; }
  .no { background: transparent; color: inherit; margin-left: 8px; }
  .done { padding: 14px 16px; border-radius: 8px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
  .done.no { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
  .plan { margin: 8px 0 0; padding-left: 20px; }
  .plan li { margin: 4px 0; word-break: break-word; }
  .intocable { border-color: #a7f3d0; background: #f6fef9; }
  .intocable .k { color: #065f46; }
  .borrador { border: 1px solid #dfe9ea; border-radius: 14px; padding: 8px 22px 22px; margin: 30px 0; background: #fff; }
  .borrador .k { position: sticky; top: 0; background: #fff; padding: 10px 0 6px; }
  .borrador h1 { color: #18283F; font-size: 27px; line-height: 1.28; margin: 14px 0 16px; }
  .borrador h2 { color: #18283F; font-size: 21px; line-height: 1.32; margin: 30px 0 10px; }
  .borrador h3 { color: #18283F; font-size: 17.5px; line-height: 1.35; margin: 22px 0 8px; }
  .borrador p { margin: 0 0 14px; font-size: 15.5px; }
  .borrador ul { margin: 0 0 14px; }
  .barra-decidir { position: sticky; bottom: 0; background: #ffffff; border-top: 1px solid #dfe9ea; padding: 14px 0; margin-top: 10px; }
  footer { margin-top: 28px; color: #6b7280; font-size: 12px; }
`;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}

function renderDecision(
  p: ApprovalPayload,
  enabled: boolean,
  entry?: { plan?: string[]; invariants?: string[] },
  draftHtml?: string,
): string {
  const yaDecidida = enabled
    ? ''
    : '<div class="box"><div class="k">Estado</div><div class="v">Esta propuesta ya tiene una decisión registrada.</div></div>';

  const plan = entry?.plan && entry.plan.length > 0
    ? `<div class="box">
        <div class="k">Qué se va a tocar</div>
        <ul class="plan">${entry.plan.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      </div>`
    : '<div class="box"><div class="k">Qué se va a tocar</div><div class="v">Sin plan detallado todavía: falta generar el borrador.</div></div>';

  const invariants = entry?.invariants && entry.invariants.length > 0
    ? `<div class="box intocable">
        <div class="k">Qué NO se toca</div>
        <ul class="plan">${entry.invariants.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      </div>`
    : '';

  const acciones = enabled
    ? `<div class="barra-decidir">
        <form method="post" action="/a/${esc(p.nonce)}">
          <input type="hidden" name="t" value="${esc(p.url)}">
          <button class="ok" name="decision" value="APROBAR" type="submit">Aprobar</button>
          <button class="no" name="decision" value="DESCARTAR" type="submit">Descartar</button>
        </form>
      </div>`
    : '';

  const borrador = draftHtml
    ? `<div class="borrador">
        <div class="k">Borrador propuesto</div>
        ${draftHtml}
      </div>`
    : '';

  return `<h1>Propuesta de intervención</h1>
<div class="sub">Mercado ${esc(p.marketId.toUpperCase())} · caduca el ${new Date(p.exp * 1000).toLocaleDateString('es-MX')}</div>
<div class="box">
  <div class="k">Contenido</div>
  <div class="v url">${esc(p.url)}</div>
</div>
<div class="box">
  <div class="k">Acción propuesta</div>
  <div class="v">${esc(p.action)}</div>
</div>
${plan}${invariants}${yaDecidida}${borrador}${acciones}
<footer>Aprobar aquí no publica nada: solo autoriza el siguiente paso. Ninguna acción se ejecuta sobre el blog sin este registro.</footer>`;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 10_000) {
        reject(new Error('cuerpo demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createApprovalServer(opts: ApprovalServerOptions) {
  const server: Server = createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/salud') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // Todas las propuestas pendientes en una sola página: una URL para todo.
    if (url.pathname === '/pendientes') {
      const entries = readFileSyncOrEmpty(opts.pendingPath);
      const pendientes = entries.filter((e) => decisionFor(opts.logPath, e.nonce) === undefined);

      const bloques = pendientes
        .map(
          (e) => `<div class="box">
        <div class="k">${esc(e.marketId.toUpperCase())} · ${esc(e.action)}</div>
        <div class="v url">${esc(e.url)}</div>
        ${e.plan && e.plan.length > 0 ? `<ul class="plan">${e.plan.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '<div class="v">Sin plan detallado.</div>'}
        <form method="post" action="/a/${esc(e.nonce)}" style="margin-top:12px;">
          <button class="ok" name="decision" value="APROBAR" type="submit">Aprobar</button>
          <button class="no" name="decision" value="DESCARTAR" type="submit">Descartar</button>
        </form>
      </div>`,
        )
        .join('');

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        page(
          'Pendientes de aprobación',
          `<h1>Pendientes de aprobación</h1>
           <div class="sub">${pendientes.length} propuesta(s) esperando decisión</div>
           ${bloques || '<div class="box">No hay propuestas pendientes.</div>'}
           <footer>Aprobar no publica nada: solo autoriza el siguiente paso.</footer>`,
        ),
      );
      return;
    }

    const m = /^\/a\/([a-f0-9]{12})$/.exec(url.pathname);
    if (!m) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page('No encontrado', '<h1>Enlace no válido</h1>'));
      return;
    }
    const nonce = m[1]!;

    // El token viaja en la query (compatibilidad) o, preferentemente, se
    // resuelve desde el registro de pendientes con el nonce de la URL corta.
    try {
      if (req.method === 'GET') {
        const token = url.searchParams.get('token') ?? pendingToken(opts.pendingPath, nonce) ?? '';
        let payload: ApprovalPayload;
        try {
          payload = verifyToken(token, opts.secret);
        } catch (err) {
          const msg = err instanceof TokenError ? err.message : 'token inválido';
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page('Enlace no válido', `<h1>Enlace no válido</h1><div class="box">${esc(msg)}</div>`));
          return;
        }
        if (payload.nonce !== nonce) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page('Enlace no válido', '<h1>El enlace no corresponde al token</h1>'));
          return;
        }

        const previa = decisionFor(opts.logPath, nonce);
        const entry = pendingEntry(opts.pendingPath, nonce);

        // El borrador se revisa aquí mismo: una página, no dos.
        let draftHtml: string | undefined;
        if (entry?.draftSlug && opts.draftsDir) {
          const file = normalize(join(opts.draftsDir, `${entry.draftSlug}.html`));
          if (file.startsWith(normalize(opts.draftsDir)) && existsSync(file)) {
            draftHtml = readFileSync(file, 'utf8');
          }
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('Aprobar intervención', renderDecision(payload, previa === undefined, entry, draftHtml)));
        return;
      }

      if (req.method === 'POST') {
        const body = await readBody(req);
        const cuerpo = new URLSearchParams(body);
        const token = cuerpo.get('t') ?? pendingToken(opts.pendingPath, nonce) ?? '';
        const decision = cuerpo.get('decision');

        if (decision !== 'APROBAR' && decision !== 'DESCARTAR') {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page('Decisión no válida', '<h1>Decisión no válida</h1>'));
          return;
        }

        let payload: ApprovalPayload;
        try {
          payload = verifyToken(token, opts.secret);
        } catch (err) {
          const msg = err instanceof TokenError ? err.message : 'token inválido';
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page('Enlace no válido', `<h1>Enlace no válido</h1><div class="box">${esc(msg)}</div>`));
          return;
        }
        if (payload.nonce !== nonce) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page('Enlace no válido', '<h1>El enlace no corresponde al token</h1>'));
          return;
        }

        recordApproval(opts.logPath, {
          at: new Date().toISOString(),
          nonce,
          fingerprint: '',
          marketId: payload.marketId,
          url: payload.url,
          action: payload.action,
          decision: decision as Decision,
          actor: opts.defaultActor ?? 'canal-google-chat',
        });

        const ok = decision === 'APROBAR';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          page(
            ok ? 'Aprobado' : 'Descartado',
            `<h1>${ok ? 'Aprobado' : 'Descartado'}</h1>
             <div class="done ${ok ? '' : 'no'}">Quedó registrado. ${ok ? 'El siguiente paso puede ejecutarse.' : 'No se hará nada con este contenido.'}</div>
             <div class="box"><div class="k">Contenido</div><div class="v url">${esc(payload.url)}</div></div>
             <footer>Registro: ${esc(nonce)} · ${new Date().toISOString()}</footer>`,
          ),
        );
        return;
      }

      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('método no permitido');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page('Error', `<h1>Error</h1><div class="box">${esc((err as Error).message)}</div>`));
    }
  }

  return {
    server,
    async listen(): Promise<number> {
      return new Promise((resolve) => {
        server.listen(opts.port, '0.0.0.0', () => {
          const addr = server.address();
          resolve(typeof addr === 'object' && addr ? addr.port : opts.port);
        });
      });
    },
    async close(): Promise<void> {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
