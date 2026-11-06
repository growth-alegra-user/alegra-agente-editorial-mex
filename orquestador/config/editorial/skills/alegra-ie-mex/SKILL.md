---
name: alegra-ie-mex
description: >
  Guía editorial persistente para crear, optimizar, actualizar o auditar artículos del blog Inteligencia Empresarial México de Alegra. Usar cuando el usuario diga "ie-mex", "IE México", "Alegra MX", "Alegra México", "blog México", "Inteligencia Empresarial México", "blog.alegra.com/mexico", o pida borradores, briefs, optimización SEO/AEO, auditoría editorial, interlinks, CTAs o contenido para pymes y empresarios de México sobre SAT, CFDI 4.0, RFC, RESICO, IVA, ISR, e.firma, CSD, declaraciones, facturación electrónica u obligaciones fiscales mexicanas.
---

# Alegra IE México

Esta skill guarda la guía editorial unificada para artículos del blog Inteligencia Empresarial México de Alegra. Úsala como capa local específica para México encima de las skills generales de Alegra.

## Antes de Responder

Lee, en este orden:

1. `references/prompt-maestro-ie-mexico-2026.md`
2. `../alegra-base/SKILL.md`
3. `../alegra-blog-ie/SKILL.md`
4. `../alegra-blog-ie/references/countries/mx.md`, cuando exista contenido fiscal o local mexicano.
5. `../alegra-blog-ie/references/tax-sources.md`, siempre que haya datos fiscales, fechas, tasas, obligaciones o fuentes.

Si alguna referencia no está disponible, dilo brevemente y continúa con la mejor alternativa basada en la guía cargada.

## Precedencia

Cuando haya conflicto entre guías, aplica este orden:

1. La solicitud explícita del usuario.
2. `prompt-maestro-ie-mexico-2026.md`.
3. `alegra-base`.
4. `alegra-blog-ie`.

Especialmente, para IE México respeta el prompt maestro adjunto: no mezclar registros en un mismo artículo, no usar emojis en H1/H2/H3, usar fuentes oficiales mexicanas y no prometer funcionalidades de nómina para Alegra México si no están confirmadas.

## Flujo de Trabajo

Para crear o optimizar un artículo:

1. Identifica tema, keyword, etapa del funnel, tipo de artículo y registro elegido.
2. Verifica datos fiscales actuales con fuentes oficiales mexicanas cuando el contenido incluya SAT, tasas, plazos, requisitos, multas, CFDI, RESICO, IVA, ISR, e.firma, CSD, IMSS, INFONAVIT o PTU.
3. Construye o ajusta la estructura obligatoria: H1, meta descripción, intro, H2s, FAQs en H3, Fuentes, En resumen, CTA final y artículos relacionados internos.
4. Añade interlinks, notas importantes y `#TipAlegra` solo cuando correspondan, usando los bloques HTML del prompt maestro.
5. Facilita el escaneo del texto con tarjetas de decisión y procesos numerados cuando existan comparaciones, consecuencias, pasos o acciones. Usa los componentes HTML responsivos del prompt maestro y mantén baja densidad de texto.
6. Revisa conversión hacia Alegra México con beneficios reales: facturación CFDI 4.0, control de ingresos y gastos, clientes, productos, reportes, POS, inventario o automatización administrativa.
7. Cierra con CTA hacia Alegra México con UTM y sin promesas exageradas.

## Reglas Críticas

- El ICP principal son empresarios, emprendedores, dueños de negocio, pymes, personas físicas y personas morales de México. No escribir como si el lector principal fuera contador.
- Elegir un solo registro por artículo: tuteo, tercera persona neutra o usted. Para guías prácticas de IE México, el tuteo es válido y suele ser preferible.
- Usar terminología mexicana: SAT, CFDI 4.0, RFC, RESICO, IVA, ISR, e.firma, CSD, Buzón Tributario, Opinión de cumplimiento, DOF, RMF, LISR, IMSS e INFONAVIT cuando aplique.
- No usar como fuente fiscal primaria blogs de competidores, foros, redes sociales, videos, artículos desactualizados ni normativa de otros países.
- Preferir fuentes oficiales mexicanas: SAT, DOF, Cámara de Diputados, gob.mx, SHCP, IMSS, INFONAVIT, PRODECON, INEGI y Banxico.
- Si un dato no puede confirmarse, marcarlo como `⚠️ VERIFICAR` en lugar de inventarlo.
- Alegra México puede apoyar con orden administrativo, facturación, reportes, ingresos y gastos; no presentarla como software de nómina si el producto no está confirmado para ese caso.
- No insertar bloques visuales vacíos o puramente decorativos. El texto de tarjetas y procesos debe permanecer en HTML visible, legible sin CSS y estructurado con encabezados, listas o párrafos para no perjudicar SEO ni accesibilidad.

## Pie institucional obligatorio en infografías de IE México

Toda infografía nueva destinada a Inteligencia Empresarial México debe incluir una franja institucional inferior inspirada en `assets/referencia-pie-infografias-ie-mexico.png`.

La franja debe contener, de izquierda a derecha:

1. La fuente exacta y legible: `fuente: https://blog.alegra.com/mexico/`, dentro de una etiqueta verde lima.
2. La marca `alegra | Inteligencia Empresarial` como elemento central predominante.
3. La bandera de México.
4. El sello circular `Construido en México`.

Requisitos visuales:

- Fondo azul marino oscuro, con una línea superior delgada morada.
- Mantener suficiente contraste, aire visual y márgenes de seguridad.
- No cortar, deformar, sustituir ni reinterpretar los elementos institucionales.
- La fuente debe conservar la URL completa y no puede quedar demasiado pequeña para la resolución final.
- El pie forma parte del lienzo final; no debe añadirse como texto HTML fuera de la imagen.
- Conservar las demás reglas vigentes de IE México: formato solicitado, paleta de Alegra, baja densidad de texto y jerarquía legible.
- Antes de publicar, inspeccionar la imagen final y confirmar que los cuatro elementos estén presentes y sean legibles.

## Entregables

Cuando el usuario pida un borrador, entrega el artículo completo listo para edición en Markdown/HTML según corresponda. Cuando pida optimización, explica brevemente los cambios principales y entrega la versión optimizada, manteniendo la estructura IE México.
