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
import { createHmac } from 'node:crypto';
import { verifyToken, TokenError, type ApprovalPayload } from './tokens.ts';
import { recordApproval, decisionFor, pendingEntry, pendingToken, type Decision, type PendingEntry } from './store.ts';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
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
  /** Carpeta de datos del agente (estado y propuestas). Por defecto `data`. */
  dataDir?: string;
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
  .err { margin-top: 8px; color: #991b1b; font-size: 14px; }
  .prop { border-top: 1px solid #e5e7eb; padding: 8px 0; }
  .prop:first-of-type { border-top: 0; }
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

type JobLite = {
  marketId: string; status: string; step: string; target: string;
  updatedAt: string; error?: string; attempts?: number;
};

const MERCADOS: Array<[string, string]> = [['mx', 'México'], ['pa', 'Panamá'], ['ve', 'Venezuela']];

/**
 * Página de trabajo: qué hizo el agente en cada mercado y acceso al artículo y
 * la infografía. Es la vista de «esto es lo que produjo hoy», sin entrar al
 * servidor ni abrir los logs.
 */
function renderHoy(dataDir: string): string {
  let jobs: JobLite[] = [];
  const estadoPath = join(dataDir, 'estado', 'ciclo.json');
  if (existsSync(estadoPath)) {
    try {
      const s = JSON.parse(readFileSync(estadoPath, 'utf8')) as { jobs?: Record<string, JobLite> };
      jobs = Object.values(s.jobs ?? {});
    } catch {
      jobs = [];
    }
  }

  const propDir = join(dataDir, 'propuestas');
  const carpetas = existsSync(propDir) ? readdirSync(propDir) : [];

  const tarjetas = MERCADOS.map(([id, nombre]) => {
    const delMercado = jobs
      .filter((j) => j.marketId === id)
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
    const ultimo = delMercado[0];

    const estado = ultimo
      ? `<div class="k">${esc(ultimo.status)} · paso «${esc(ultimo.step)}»</div>
         <div class="v">${esc(ultimo.target)}</div>
         <div class="sub">${esc((ultimo.updatedAt ?? '').slice(0, 16).replace('T', ' '))}${ultimo.attempts ? ` · ${ultimo.attempts} intento(s)` : ''}</div>
         ${ultimo.error && ultimo.status !== 'hecho' ? `<div class="err">${esc(ultimo.error)}</div>` : ''}`
      : '<div class="sub">Sin corridas registradas en este mercado.</div>';

    const props = carpetas
      .filter((d) => d.startsWith(`${id}-`) && !d.endsWith('-offline'))
      .sort()
      .reverse()
      .slice(0, 6)
      .map((d) => {
        const slug = d.slice(id.length + 1).replace(/-offline$/, '');
        const base = `/p/${id}/${slug}`;
        const piezas: string[] = [];
        if (existsSync(join(propDir, d, 'articulo.html'))) piezas.push(`<a href="${base}/articulo.html">leer artículo</a>`);
        if (existsSync(join(propDir, d, 'infografia.png'))) piezas.push(`<a href="${base}/infografia.png">infografía</a>`);
        if (existsSync(join(propDir, d, 'PROPUESTA.md'))) piezas.push(`<a href="${base}/PROPUESTA.md">ficha del cambio</a>`);
        return `<div class="prop"><div class="v">${esc(slug)}</div><div class="sub">${piezas.join(' · ') || 'sin artefactos'}</div></div>`;
      })
      .join('');

    return `<div class="box">
      <div class="k">${esc(nombre.toUpperCase())}</div>
      ${estado}
      ${props ? `<div style="margin-top:14px"><div class="k">Propuestas en disco</div>${props}</div>` : ''}
    </div>`;
  }).join('');

  return `<h1>Qué hizo el agente</h1>
    <div class="sub">Estado por mercado: lo último que hizo cada uno y lo que quedó en disco para revisar.</div>
    ${tarjetas}
    <footer>El ciclo publica solo y lo deja dicho en el aviso del Chat. Esta página muestra lo último que hizo cada mercado y las propuestas que quedaron en disco.</footer>`;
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
      // `commit`: Coolify inyecta SOURCE_COMMIT al construir. Sin esto no hay
      // forma de saber si el contenedor que responde tiene el código de main o
      // la imagen de la semana pasada («main con el cambio» ≠ «contenedor al día»).
      res.end(JSON.stringify({ ok: true, commit: process.env.SOURCE_COMMIT ?? null }));
      return;
    }

    // Qué hizo el agente: una URL para ver el trabajo real de cada mercado.
    if (url.pathname === '/hoy' || url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page('Hoy', renderHoy(opts.dataDir ?? 'data')));
      return;
    }

    // Ver un artefacto de propuesta (artículo, infografía o la ficha en markdown).
    // El slug admite mayúsculas: las carpetas de rechazo llevan la marca de
    // tiempo ISO («rechazado-2026-11-13T13-22-52-854Z»), y con el patrón anterior
    // /hoy enlazaba a rechazos que su propia ruta no podía abrir.
    const art = /^\/p\/([a-z]{2})\/([A-Za-z0-9-]+)\/(articulo\.html|infografia\.png|PROPUESTA\.md)$/.exec(url.pathname);
    if (art) {
      const [, mk, slug, file] = art as unknown as [string, string, string, string];
      const ruta = join(opts.dataDir ?? 'data', 'propuestas', `${mk}-${slug}`, file);
      if (!existsSync(ruta)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('no existe');
        return;
      }
      const tipo = file.endsWith('.png') ? 'image/png' : file.endsWith('.md') ? 'text/plain; charset=utf-8' : 'text/html; charset=utf-8';
      res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
      res.end(readFileSync(ruta));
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

    // ── Novedades oficiales puestas a mano ─────────────────────────────────
    /**
     * Canal para mercados cuya autoridad no se deja leer (Venezuela). La firma
     * del enlace se deriva de APP_SECRET: quien la tenga puede proponer una
     * novedad, pero no tocar nada más. La novedad entra al radar con las mismas
     * compuertas que una fuente automática: enlace oficial y contradicción
     * demostrada antes de tocar una página.
     */
    const firmaNovedades = createHmac('sha256', opts.secret).update('novedades').digest('hex').slice(0, 24);
    if (url.pathname === '/novedades') {
      const firmaOk = (f: string): boolean => f === firmaNovedades;
      if (req.method === 'POST') {
        const cuerpo = new URLSearchParams(await readBody(req));
        if (!firmaOk(cuerpo.get('f') ?? '')) {
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(page('Enlace no válido', '<h1>Enlace no válido</h1><div class="box">La firma no corresponde.</div>'));
          return;
        }
        const marketRaw = (cuerpo.get('market') ?? 've').toLowerCase();
        const market = /^[a-z]{2}$/.test(marketRaw) ? marketRaw : 've';
        const enlace = (cuerpo.get('url') ?? '').trim();
        const texto = (cuerpo.get('texto') ?? '').trim();
        if (!/^https?:\/\/[^\s]+$/i.test(enlace) || texto.length < 30) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            page(
              'Falta información',
              `<h1>Falta información</h1><div class="box">Se necesita un enlace oficial (http/https) y al menos 30 caracteres de texto con el dato publicado.</div><p><a href="/novedades?f=${esc(firmaNovedades)}">Volver</a></p>`,
            ),
          );
          return;
        }
        const carpeta = join(opts.dataDir ?? 'data', 'entrada', 'novedades');
        mkdirSync(carpeta, { recursive: true });
        appendFileSync(
          join(carpeta, `${market}.jsonl`),
          `${JSON.stringify({ agregadoEn: new Date().toISOString(), fecha: new Date().toISOString().slice(0, 10), url: enlace, texto: texto.slice(0, 4000) })}\n`,
          'utf8',
        );
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          page(
            'Novedad guardada',
            `<h1>Novedad guardada</h1>
             <div class="done">Quedó en la cola de ${esc(market.toUpperCase())}. La próxima corrida la evalúa con las mismas reglas que una fuente automática.</div>
             <div class="box"><div class="k">Enlace</div><div class="v url">${esc(enlace)}</div></div>
             <div class="box"><div class="k">Texto</div><div class="v">${esc(texto.slice(0, 600))}</div></div>
             <p><a href="/novedades?f=${esc(firmaNovedades)}">Registrar otra</a></p>`,
          ),
        );
        return;
      }
      if (!firmaOk(url.searchParams.get('f') ?? '')) {
        res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('Enlace no válido', '<h1>Enlace no válido</h1><div class="box">Falta la firma del enlace.</div>'));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        page(
          'Novedades oficiales',
          `<h1>Registrar una novedad oficial</h1>
           <div class="sub">Para mercados sin fuente automática (Venezuela) o para una providencia que ya viste. El agente solo la usará si el enlace es oficial y la novedad contradice un dato publicado.</div>
           <form method="post" action="/novedades">
             <input type="hidden" name="f" value="${esc(firmaNovedades)}" />
             <div class="box">
               <div class="k">Mercado</div>
               <select name="market" style="font:inherit;padding:8px;width:100%;margin-top:6px;">
                 <option value="ve">Venezuela</option>
                 <option value="mx">México</option>
                 <option value="pa">Panamá</option>
               </select>
             </div>
             <div class="box">
               <div class="k">Enlace oficial (SENIAT, Gaceta Oficial, DOF, SAT, DGI, MEF)</div>
               <input name="url" type="url" placeholder="https://www.gacetaoficial.gob.ve/..." style="font:inherit;padding:8px;width:100%;margin-top:6px;" />
             </div>
             <div class="box">
               <div class="k">Qué publicó (título y dato concreto)</div>
               <textarea name="texto" rows="6" placeholder="Providencia SNAT/2026/00093: nuevas normas de facturación. Deroga la obligación de máquinas fiscales y fija un plazo de 180 días." style="font:inherit;padding:8px;width:100%;margin-top:6px;"></textarea>
             </div>
             <button class="ok" type="submit">Registrar</button>
           </form>
           <footer>No publica nada: solo deja la novedad para que el ciclo la evalúe.</footer>`,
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
