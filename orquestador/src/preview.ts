/**
 * Vista previa local de los borradores.
 *
 * Sirve `data/borradores/*.html` en un documento con la tipografía del blog,
 * para revisar el diseño antes de subir nada. Es solo lectura y solo sirve
 * archivos de esa carpeta.
 */

import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, normalize } from 'node:path';

const SHELL = (title: string, body: string): string => `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 32px 20px 72px;
    font-family: Lexend, -apple-system, system-ui, "Segoe UI", sans-serif;
    color: #2b3b48; background: #ffffff;
    font-size: 16.5px; line-height: 1.75;
  }
  main { max-width: 760px; margin-inline: auto; }
  h1 { color: #18283F; font-size: 32px; line-height: 1.25; margin: 0 0 22px; font-weight: 800; }
  h2 { color: #18283F; font-size: 24px; line-height: 1.3; margin: 40px 0 14px; font-weight: 800; }
  h3 { color: #18283F; font-size: 19px; line-height: 1.35; margin: 28px 0 10px; font-weight: 700; }
  p { margin: 0 0 18px; }
  a { color: #0066cc; }
  ul { margin: 0 0 18px; }
  .barra {
    max-width: 760px; margin: 0 auto 28px; padding: 12px 16px;
    border: 1px solid #dfe9ea; border-radius: 12px; background: #f8fbfb;
    font-size: 13px; color: #5b6b78; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  }
  .barra b { color: #18283F; }
</style>
</head>
<body>
<div class="barra"><span>Vista previa del borrador · <b>${title}</b></span><span>No publicado · no existe en el blog</span></div>
<main>${body}</main>
</body>
</html>`;

export function createPreviewServer(opts: { dir: string; port: number }) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');

    if (url.pathname === '/' || url.pathname === '') {
      const files = listDrafts(opts.dir);
      const links = files
        .map((f) => `<li><a href="/${f}">${f.replace(/\.html$/, '')}</a></li>`)
        .join('\n');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(SHELL('Borradores', `<h1>Borradores</h1><ul>${links || '<li>Sin borradores todavía.</li>'}</ul>`));
      return;
    }

    // Solo nombres simples de esa carpeta: nada de rutas ni extensiones raras.
    const name = url.pathname.replace(/^\//, '');
    if (!/^[a-z0-9._-]+\.html$/i.test(name)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
      return;
    }

    const full = normalize(join(opts.dir, name));
    if (!full.startsWith(normalize(opts.dir)) || !existsSync(full)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
      return;
    }

    const body = readFileSync(full, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(SHELL(name.replace(/\.html$/, ''), body));
  });

  return {
    server,
    listen: (): Promise<number> =>
      new Promise((resolve) => {
        server.listen(opts.port, '0.0.0.0', () => {
          const a = server.address();
          resolve(typeof a === 'object' && a ? a.port : opts.port);
        });
      }),
    close: (): Promise<void> => new Promise((resolve) => server.close(() => resolve())),
  };
}

function listDrafts(dir: string): string[] {
  try {
    return readdirSync(dir).filter((f) => f.endsWith('.html')).sort();
  } catch {
    return [];
  }
}
