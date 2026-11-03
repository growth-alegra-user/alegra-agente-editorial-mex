/** Revisa una entrada publicada: títulos, meta, imagen y estructura. */
const url = process.argv[2] ?? 'https://blog.alegra.com/mexico/que-es-certifica/';
const r = await fetch(`${url}?v=${Date.now()}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AlegraIE/1.0)' } });
const h = await r.text();
const uno = (re: RegExp) => (re.exec(h)?.[1] ?? '').trim();

console.log('HTTP', r.status);
console.log('H1 en la página:', (h.match(/<h1/gi) ?? []).length);
console.log('title:', uno(/<title>([\s\S]*?)<\/title>/i).slice(0, 110));
console.log('meta description:', uno(/<meta name="description" content="([^"]*)"/i).slice(0, 130) || '(sin meta description)');
console.log('og:image:', uno(/<meta property="og:image" content="([^"]*)"/i).slice(0, 120) || '(sin imagen social)');
console.log('H2:', (h.match(/<h2/gi) ?? []).length, '| tablas:', (h.match(/<table/gi) ?? []).length, '| figuras:', (h.match(/<figure/gi) ?? []).length);
