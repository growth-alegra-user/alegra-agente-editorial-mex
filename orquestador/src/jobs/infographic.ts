/**
 * Infografía 1080×1080 generada como HTML y renderizada con Chrome headless.
 *
 * Nunca con IA de imágenes: los modelos deforman cifras y tildes, y en una
 * pieza fiscal un número mal escrito es un error grave.
 *
 * Estructura aprobada: cabecera a dos líneas, 2-3 tarjetas o hasta 6, franja
 * inferior con tres hitos y pie con la fuente.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type InfographicData = {
  line1: string;
  line2: string;
  subtitle: string;
  cards: Array<{ title: string; text: string }>;
  steps: [string, string, string];
  source: string;
};

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

export function chromePath(): string | null {
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p;
  return null;
}

const ACENTOS = ['#0b8f7f', '#5d7a10', '#0d7f8c', '#18283F', '#0b8f7f', '#5d7a10'];
const FONDOS = ['#F1FBF7', '#F7FDE9', '#EAFBF8', '#F4F7F9', '#F1FBF7', '#F7FDE9'];

export function buildInfographicHtml(d: InfographicData): string {
  const cards = d.cards
    .slice(0, 6)
    .map(
      (c, i) => `    <article class="card">
      <span class="num" style="background:${i % 2 === 0 ? '#B0EE44' : '#06ecd0'}">${i + 1}</span><span class="ctit">${escapeHtml(clipTitle(c.title, 60))}</span>
      <p class="ctxt">${escapeHtml(clip(c.text, 168))}</p>
    </article>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Lexend:wght@400;600;800&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:1080px;height:1080px;overflow:hidden;background:#fff;font-family:Lexend,system-ui,sans-serif;color:#2b3b48}
  .canvas{position:relative;width:1080px;height:1080px;padding:44px 46px;display:flex;flex-direction:column}
  .deco-1{position:absolute;width:230px;height:230px;border-radius:50%;background:#DFF8EF;top:-110px;left:-90px}
  header{position:relative;margin-bottom:22px;flex:0 0 auto}
  h1{font-size:44px;line-height:1.08;font-weight:800;color:#18283F;letter-spacing:-.5px}
  h1 span{display:block;color:#0b8f7f}
  .sub{margin-top:12px;font-size:19px;color:#42525f;line-height:1.4}
  .grid{flex:1 1 auto;display:grid;grid-template-columns:1fr 1fr;grid-auto-rows:1fr;gap:16px}
  .card{position:relative;display:flex;flex-direction:column;padding:22px 22px;border:1px solid #dfe9ea;border-radius:16px;background:#fff}
  .num{width:34px;height:34px;border-radius:50%;display:inline-block;text-align:center;line-height:34px;font-weight:800;font-size:16px;color:#0c2334;margin-right:10px;vertical-align:middle;flex:0 0 auto}
  .ctit{display:inline-block;width:calc(100% - 48px);vertical-align:middle;font-size:20px;font-weight:800;color:#18283F;line-height:1.25}
  .ctxt{margin-top:10px;font-size:17px;line-height:1.55}
  footer{position:relative;margin-top:20px;background:#DFF8EF;border-radius:22px;padding:20px 26px 18px;flex:0 0 auto}
  .ftit{font-size:19px;font-weight:800;color:#18283F;margin-bottom:14px}
  .linea{position:relative;display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}
  .linea:before{content:"";position:absolute;top:11px;left:8%;right:8%;height:4px;background:rgba(11,143,127,.5);border-radius:4px}
  .hito{position:relative;text-align:center}
  .punto{position:relative;z-index:2;width:26px;height:26px;border-radius:50%;background:#fff;border:4px solid #0b8f7f;margin:0 auto 9px}
  .htxt{font-size:16px;line-height:1.35;color:#2b3b48;font-weight:600}
  .pie{margin-top:12px;font-size:16px;color:#2b3b48;line-height:1.4}
</style></head>
<body><div class="canvas">
  <div class="deco-1"></div>
  <header>
    <h1>${escapeHtml(d.line1)}<span>${escapeHtml(d.line2)}</span></h1>
    <p class="sub">${escapeHtml(clip(d.subtitle, 104))}</p>
  </header>
  <section class="grid">
${cards}
  </section>
  <footer>
    <p class="ftit">En tres pasos</p>
    <div class="linea">
      <div class="hito"><div class="punto"></div><p class="htxt">${escapeHtml(d.steps[0])}</p></div>
      <div class="hito"><div class="punto"></div><p class="htxt">${escapeHtml(d.steps[1])}</p></div>
      <div class="hito"><div class="punto"></div><p class="htxt">${escapeHtml(d.steps[2])}</p></div>
    </div>
    <p class="pie">${escapeHtml(d.source)}</p>
  </footer>
</div></body></html>`;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Recorta en límite de palabra y avisa con puntos suspensivos.
 * Cortar a mitad de palabra («Contiene tu nomb») deja la pieza inutilizable.
 */
export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  // Preferir cerrar en punto seguido: una tarjeta debe leerse completa.
  const sentence = cut.lastIndexOf('. ');
  if (sentence > max * 0.55) return cut.slice(0, sentence + 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[,;:.¡¿]$/, '')}…`;
}

/** Como clip, pero sin dejar colgada una preposición o conjunción al final. */
export function clipTitle(text: string, max: number): string {
  let t = clip(text, max);
  t = t.replace(/\s+(?:y|o|e|u|a|de|del|en|con|sin|para|por|que|cómo|como|paso a)\s*…$/i, '…');
  t = t.replace(/\s*…$/, '');
  return t.length > 0 ? t : clip(text, max);
}

export type RenderResult = { ok: boolean; png?: string; width?: number; height?: number; error?: string };

/** Renderiza el HTML a PNG 1080×1080 y verifica la medida leyendo la cabecera. */
export function renderInfographic(htmlPath: string, pngPath: string): RenderResult {
  const chrome = chromePath();
  if (!chrome) {
    return { ok: false, error: 'no hay Chrome/Chromium disponible para renderizar la infografía' };
  }
  mkdirSync(dirname(pngPath), { recursive: true });

  try {
    execFileSync(
      chrome,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-sandbox',
        '--window-size=1080,1080',
        '--force-device-scale-factor=1',
        '--virtual-time-budget=12000',
        '--default-background-color=FFFFFFFF',
        `--screenshot=${pngPath.replace(/\\/g, '/')}`,
        `file:///${htmlPath.replace(/\\/g, '/')}`,
      ],
      { stdio: 'ignore', timeout: 90_000 },
    );
  } catch (err) {
    return { ok: false, error: `Chrome falló: ${(err as Error).message}` };
  }

  if (!existsSync(pngPath)) return { ok: false, error: 'no se generó el PNG' };

  const buf = readFileSync(pngPath);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== 1080 || height !== 1080) {
    return { ok: false, error: `medida inesperada: ${width}×${height}` };
  }
  return { ok: true, png: pngPath, width, height };
}

export function writeInfographicHtml(path: string, data: InfographicData): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buildInfographicHtml(data), 'utf8');
  return path;
}
