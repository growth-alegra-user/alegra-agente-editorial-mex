import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cards, steps, table, notaImportante, interlink, tipAlegra, cta, resumen, PALETTE, esc } from '../src/drafts/html.ts';
import { renderDraft, type DraftContent } from '../src/drafts/render.ts';
import { validateDraft, extractHeadings, countComponents, normalize, DEFAULT_RULES } from '../src/drafts/seo.ts';

const SCOPE = { host: 'blog.alegra.com', pathPrefix: '/mexico/' };

const parrafo = (tema: string): string =>
  `La constancia de situación fiscal es un documento que todo contribuyente necesita para facturar y cumplir con el SAT. ` +
  `En la práctica, obtenerla requiere conocer el portal correcto y tener a mano tu contraseña y RFC. ` +
  `${tema}. Además conviene verificar que los datos coinciden con tu opinión de cumplimiento y con tu constancia fiscal sat vigente. ` +
  `Cualquier diferencia entre el régimen y las actividades registradas debe corregirse antes de descargar constancia sat. ` +
  `Este documento se actualiza cuando cambias de domicilio, de régimen o de actividad económica, y muchas empresas lo piden en sus procesos.`;

function documentoValido(): DraftContent {
  const seccion = (h2: string, tema: string): DraftContent['sections'][number] => ({
    h2,
    paragraphs: [parrafo(tema), parrafo(`${tema} en el segundo párrafo`)],
  });

  return {
    title: 'Constancia de situación fiscal: cómo obtenerla en 2026',
    metaDescription:
      'Aprende qué es la constancia de situación fiscal, cómo descargarla paso a paso en el portal del SAT y qué revisar antes de tramitarla este año.',
    slug: 'constancia-de-situacion-fiscal',
    primaryKeyword: 'constancia de situación fiscal',
    secondaryKeywords: ['constancia fiscal sat', 'descargar constancia sat', 'opinión de cumplimiento'],
    h1: 'Constancia de situación fiscal: qué es y cómo obtenerla paso a paso',
    intro: [parrafo('Introducción uno'), parrafo('Introducción dos')],
    ficha: {
      title: 'La constancia, en cuatro datos',
      tag: 'Dato clave',
      items: [
        { value: 'Gratis', label: 'El trámite no tiene costo' },
        { value: '10 min', label: 'Tiempo promedio en línea' },
        { value: '2 vías', label: 'Contraseña o e.firma' },
        { value: 'RFC', label: 'Único requisito' },
      ],
    },
    sections: [
      { ...seccion('Qué es la constancia de situación fiscal y para qué sirve', 'Qué es') },
      {
        ...seccion('Cómo descargar la constancia paso a paso', 'Paso a paso'),
        component: {
          type: 'steps',
          items: [
            'Entra al portal del SAT con tu contraseña.',
            'Abre el apartado de identificación y selecciona la constancia.',
            'Descarga el PDF y verifica tus datos fiscales.',
          ],
        },
      },
      {
        ...seccion('Datos que debes revisar en tu constancia', 'Datos'),
        h3: [{ text: 'Régimen fiscal y actividades registradas', paragraphs: [parrafo('Régimen')] }],
      },
      {
        ...seccion('Errores comunes al obtener la constancia', 'Errores'),
        component: {
          type: 'nota',
          text: 'El portal del SAT puede pedir actualización de datos si cambiaste de domicilio fiscal. Revisa el plazo vigente antes de presentar tu declaración.',
          sourceUrl: 'https://www.sat.gob.mx/consultas/identificacion',
          sourceTitle: 'SAT — Consultas de identificación',
        },
      },
      {
        ...seccion('Cómo se relaciona con tu opinión de cumplimiento', 'Opinión'),
        component: { type: 'interlink', url: 'https://blog.alegra.com/mexico/opinion-de-cumplimiento-obligaciones-fiscales/', title: 'Qué significa estar al corriente con el SAT' },
      },
    ],
    faqs: [
      { q: '¿Cuánto tarda en emitirse la constancia?', a: parrafo('Tiempo') },
      { q: '¿Se puede obtener sin contraseña?', a: parrafo('Sin contraseña') },
    ],
    leadMagnet: {
      title: 'Checklist de la constancia de situación fiscal',
      description: 'Los seis datos que el SAT revisa antes de emitirla.',
      bullets: ['Qué datos comparar', 'Qué hacer si no coincide el régimen'],
      ctaText: 'Descargar checklist',
    },
  };
}

const LEAD_URL = 'https://blog.alegra.com/mexico/descargables/';

test('el documento válido pasa todas las reglas', () => {
  const d = documentoValido();
  const html = renderDraft(d, { leadMagnetUrl: LEAD_URL });
  const r = validateDraft(html, d, SCOPE);
  assert.deepEqual(r.errors, []);
  assert.ok(r.ok);
  assert.ok(r.metrics.words > DEFAULT_RULES.minWords, `palabras: ${r.metrics.words}`);
  assert.ok(r.metrics.h2 >= 3);
  assert.equal(r.metrics.h1, 1);
  assert.ok(r.metrics.components >= 1);
});

test('la ficha de datos va siempre antes del primer H2', () => {
  const d = documentoValido();
  const html = renderDraft(d, { leadMagnetUrl: LEAD_URL });
  const posFicha = html.indexOf('class="ie-num"');
  const posH2 = html.indexOf('<h2');
  assert.ok(posFicha > -1, 'la ficha debe existir');
  assert.ok(posFicha < posH2, 'la ficha debe ir antes del primer H2');
  assert.deepEqual(validateDraft(html, d, SCOPE).errors, []);
});

test('sin ficha el borrador no pasa', () => {
  const d = documentoValido();
  const { ficha: _omitida, ...sinFicha } = d;
  const html = renderDraft(sinFicha as typeof d, { leadMagnetUrl: LEAD_URL });
  const r = validateDraft(html, sinFicha as typeof d, SCOPE);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /falta la ficha/.test(e)), r.errors.join(' | '));
});

test('una ficha con un solo dato no pasa', () => {
  const d = documentoValido();
  d.ficha = { title: 'Un dato', items: [{ value: 'Solo uno', label: 'no basta' }] };
  const html = renderDraft(d, { leadMagnetUrl: LEAD_URL });
  const r = validateDraft(html, d, SCOPE);
  assert.ok(r.errors.some((e) => /entre 2 y 4 datos/.test(e)), r.errors.join(' | '));
});

test('la ficha no usa verdes ni encabezados sueltos', () => {
  const d = documentoValido();
  const html = renderDraft(d, { leadMagnetUrl: LEAD_URL });
  const ficha = html.slice(html.indexOf('class="ie-num"'), html.indexOf('</div>\n\n<h2'));
  assert.ok(!/#a8e62e|#f4fbdf|#dcefab/i.test(ficha), 'la ficha no debe llevar verde lima');
  assert.ok(!/<h3/i.test(ficha), 'la ficha no puede meter un H3 antes del primer H2');
});

test('sin lead magnet el borrador no pasa', () => {
  const d = documentoValido();
  delete d.leadMagnet;
  const r = validateDraft(renderDraft(d, { leadMagnetUrl: LEAD_URL }), d, SCOPE);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /falta el bloque de lead magnet/.test(e)));
});

test('el lead magnet trae su botón de descarga', () => {
  const html = renderDraft(documentoValido(), { leadMagnetUrl: LEAD_URL });
  assert.ok(html.includes(LEAD_URL));
  assert.ok(html.includes('🎁 Descargar checklist'));
  assert.ok(html.includes('Checklist de la constancia de situación fiscal'));
});

test('los H1/H2/H3 se leen fuera de los componentes', () => {
  const html = renderDraft(documentoValido());
  const hs = extractHeadings(html);
  assert.equal(hs[0]!.level, 1);
  assert.ok(hs.filter((h) => h.level === 2).length >= 5);
  assert.ok(hs.some((h) => h.level === 3));
});

test('un H3 antes del primer H2 rompe la jerarquía', () => {
  const d = documentoValido();
  d.sections[0]!.component = undefined;
  d.sections[0]!.h3 = [{ text: 'Subsección adelantada', paragraphs: [parrafo('x')] }];
  const html = renderDraft(d).replace(/<h2>/, '<h3>Sub</h3><h2>');
  const r = validateDraft(html, d, SCOPE);
  assert.ok(r.errors.some((e) => /jerarquía está invertida/.test(e)) || !r.ok);
});

test('sin la keyword principal en el H1 falla', () => {
  const d = documentoValido();
  d.h1 = 'Cómo hacer un trámite en línea';
  const r = validateDraft(renderDraft(d), d, SCOPE);
  assert.ok(r.errors.some((e) => /keyword principal no aparece en el H1/.test(e)));
});

test('una keyword secundaria ausente se detecta', () => {
  const d = documentoValido();
  d.secondaryKeywords = [...d.secondaryKeywords, 'declaración anual personas morales'];
  const r = validateDraft(renderDraft(d), d, SCOPE);
  assert.ok(r.errors.some((e) => /declaración anual personas morales/.test(e)));
});

test('un slug con acentos o mayúsculas se rechaza', () => {
  const d = documentoValido();
  d.slug = 'Constancia de Situación Fiscal';
  const r = validateDraft(renderDraft(d), d, SCOPE);
  assert.ok(r.errors.some((e) => /slug inválido/.test(e)));
});

test('un ancla no descriptiva se rechaza', () => {
  const d = documentoValido();
  d.sections[4]!.component = { type: 'interlink', url: 'https://blog.alegra.com/mexico/otro/', title: 'clic aquí' };
  const r = validateDraft(renderDraft(d), d, SCOPE);
  assert.ok(r.errors.some((e) => /ancla no descriptiva/.test(e)));
});

test('los enlaces de otro mercado no cuentan como internos', () => {
  const d = documentoValido();
  d.sections[4]!.component = { type: 'interlink', url: 'https://blog.alegra.com/colombia/otro/', title: 'Artículo de Colombia' };
  const r = validateDraft(renderDraft(d), d, SCOPE);
  assert.ok(r.errors.some((e) => /faltan enlaces internos/.test(e)));
});

test('un texto corto no pasa el mínimo de extensión', () => {
  const d = documentoValido();
  d.sections = d.sections.slice(0, 1);
  d.sections[0]!.paragraphs = ['Texto muy corto.'];
  d.intro = ['Breve.'];
  const r = validateDraft(renderDraft(d), d, SCOPE);
  assert.ok(r.errors.some((e) => /extensión insuficiente/.test(e)));
});

test('demasiados componentes se rechaza', () => {
  const d = documentoValido();
  const comp = { type: 'tip' as const, text: 'Usa Alegra para facturar en minutos desde el celular.' };
  d.sections[0]!.component = comp;
  d.sections[1]!.component = comp;
  d.sections[2]!.component = comp;
  d.sections[3]!.component = comp;
  // Con el límite por defecto (5) cuatro tarjetas son válidas: para probar el
  // rechazo se usa un límite de 3, que es el caso que el validador debe cortar.
  const r = validateDraft(renderDraft(d), d, SCOPE, { ...DEFAULT_RULES, maxComponents: 3 });
  assert.ok(r.errors.some((e) => /demasiados componentes/.test(e)));
});

test('la paleta y los componentes respetan la guía', () => {
  assert.equal(PALETTE.azul, '#18283F');
  assert.equal(PALETTE.aqua, '#06ecd0');
  assert.equal(PALETTE.verde, '#B0EE44');

  assert.match(cards([{ title: 'A', text: 'B' }]), /repeat\(auto-fit,minmax\(240px,1fr\)\)/);
  assert.match(steps(['uno']), /border-radius:50%/);
  assert.match(table(['H'], [['v']]), /<figure[\s\S]*<table/);
  assert.match(notaImportante('t', 'https://sat.gob.mx', 'SAT'), /border-left:5px solid #B0EE44/);
  assert.match(interlink('https://x/y', 'Título'), /Te puede interesar/);
  assert.match(tipAlegra('t'), /#TipAlegra/);
  assert.match(cta('Descargar', 'https://x/y'), /🎁/);
  assert.match(resumen(['a']), /En resumen/);

  // El texto se escapa: no se puede inyectar HTML desde el contenido.
  assert.match(esc('<script>alert(1)</script>'), /&lt;script&gt;/);
});

test('countComponents cuenta componentes de cuerpo y no el cierre', () => {
  const comp = [
    cards([{ title: 'a', text: 'b' }]),
    steps(['x']),
    table(['h'], [['v']]),
    notaImportante('t', 'https://a/b', 'c'),
    interlink('https://a/b', 'c'),
    tipAlegra('t'),
    cta('t', 'https://a/b'),
    resumen(['x']),
  ].join('\n');
  // 7 componentes de cuerpo; «En resumen» se detecta pero no cuenta.
  assert.equal(countComponents(comp), 7);
});

test('normalize quita acentos y mayúsculas', () => {
  assert.equal(normalize('Situación FISCAL, año'), 'situacion fiscal ano');
});
