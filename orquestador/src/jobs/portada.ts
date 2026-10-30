/**
 * Imagen principal de la entrada (1200×630, la medida que usan las redes y el
 * destacado de WordPress). Se genera con el mismo Chromium que la infografía,
 * así que no necesita servicios externos ni licencias.
 *
 * No lleva texto inventado: solo el título de la entrada, el tema y la marca.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { chromePath, escapeHtml, clipTitle, type RenderResult } from './infographic.ts';

export type PortadaData = {
  title: string;
  /** Etiqueta pequeña arriba del título: el país y el tema. */
  kicker: string;
  market: string;
};

export const PORTADA_W = 1200;
export const PORTADA_H = 630;

export function buildPortadaHtml(d: PortadaData): string {
  const titulo = escapeHtml(clipTitle(d.title, 96));
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:${PORTADA_W}px;height:${PORTADA_H}px;overflow:hidden;
    font-family:Lexend,system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;background:#18283F}
  .canvas{position:relative;width:100%;height:100%;padding:64px 72px;display:flex;flex-direction:column;justify-content:space-between}
  .glow{position:absolute;width:520px;height:520px;border-radius:50%;right:-160px;top:-190px;
    background:radial-gradient(circle at 40% 40%, rgba(6,236,208,.30), rgba(6,236,208,0) 70%)}
  .bar{position:absolute;left:0;top:0;height:10px;width:100%;
    background:linear-gradient(90deg,#06ecd0 0%,#B0EE44 100%)}
  .kicker{display:inline-flex;align-items:center;gap:10px;font-size:20px;font-weight:800;
    letter-spacing:.14em;text-transform:uppercase;color:#06ecd0}
  .kicker span{width:44px;height:3px;background:#06ecd0;display:inline-block;border-radius:3px}
  h1{margin-top:26px;font-size:58px;line-height:1.1;font-weight:800;letter-spacing:-1.2px;max-width:960px}
  .foot{display:flex;align-items:center;justify-content:space-between;font-size:22px;color:#cfe0e8}
  .brand{display:flex;align-items:center;gap:14px;font-weight:800;font-size:26px;color:#fff}
  .dot{width:18px;height:18px;border-radius:5px;background:#06ecd0}
</style></head>
<body><div class="bar"></div><div class="canvas">
  <div class="glow"></div>
  <div>
    <div class="kicker"><span></span>${escapeHtml(d.kicker)}</div>
    <h1>${titulo}</h1>
  </div>
  <div class="foot">
    <div class="brand"><span class="dot"></span>Inteligencia Empresarial</div>
  </div>
</div></body></html>`;
}

export function writePortadaHtml(path: string, data: PortadaData): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buildPortadaHtml(data), 'utf8');
  return path;
}

export function renderPortada(htmlPath: string, pngPath: string): RenderResult {
  const chrome = chromePath();
  if (!chrome) return { ok: false, error: 'no hay Chrome/Chromium disponible para la portada' };
  mkdirSync(dirname(pngPath), { recursive: true });

  try {
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-sandbox',
        `--window-size=${PORTADA_W},${PORTADA_H}`,
        '--force-device-scale-factor=1',
        '--virtual-time-budget=10000',
        '--default-background-color=FF18283F',
        `--screenshot=${pngPath.replace(/\\/g, '/')}`,
        `file:///${htmlPath.replace(/\\/g, '/')}`,
      ],
      { stdio: 'ignore', timeout: 90_000 },
    );
  } catch (err) {
    return { ok: false, error: `Chrome falló: ${(err as Error).message}` };
  }

  if (!existsSync(pngPath)) return { ok: false, error: 'no se generó el PNG de portada' };

  const buf = readFileSync(pngPath);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== PORTADA_W || height !== PORTADA_H) {
    return { ok: false, error: `medida inesperada: ${width}×${height}` };
  }
  return { ok: true, png: pngPath, width, height };
}
