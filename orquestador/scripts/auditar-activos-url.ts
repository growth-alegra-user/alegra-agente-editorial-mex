/** Inventario rápido de activos de una URL pública (sin modelo). */
const urls = process.argv.slice(2);
for (const url of urls) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AlegraIE/1.0)' } });
  const html = await r.text();
  const n = (re: RegExp): number => (html.match(re) ?? []).length;
  console.log(`\n${url}`);
  console.log(`  HTTP ${r.status} · ${html.length} caracteres`);
  console.log(`  H1 ${n(/<h1/gi)} · H2 ${n(/<h2/gi)} · H3 ${n(/<h3/gi)}`);
  console.log(`  tablas ${n(/<table/gi)} · filas ${n(/<tr/gi)} · listas ${n(/<(ul|ol)/gi)} · imágenes ${n(/<img/gi)}`);
  console.log(`  iframes ${n(/<iframe/gi)} · formularios ${n(/<form/gi)}`);
  console.log(`  enlaces internos ${n(/href="https:\/\/blog\.alegra\.com/gi)} · externos ${n(/href="https?:\/\/(?!blog\.alegra\.com)/gi)}`);
  console.log(`  fuentes oficiales ${n(/href="[^"]*(sat\.gob\.mx|dgi\.mef\.gob\.pa|mef\.gob\.pa|seniat\.gob\.ve|dof\.gob\.mx)[^"]*"/gi)}`);
  console.log(`  FAQ ${/preguntas frecuentes/i.test(html) ? 'sí' : 'no'} · calculadora ${/calculadora|simulador|prevalidador/i.test(html) ? 'sí' : 'no'}`);
}
