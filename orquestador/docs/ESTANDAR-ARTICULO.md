# Estándar de artículo IE — patrón único para todos los mercados

Este documento fija cómo debe salir **cualquier** artículo de Inteligencia
Empresarial, en cualquier país. No es una sugerencia de estilo: es el contrato
que el validador y las pruebas hacen cumplir.

Nació de corregir el artículo de la Constancia de Situación Fiscal de México, y
toma como referencia visual los artículos de horas trabajadas en Colombia y de
precio de venta en México.

## 1. Orden obligatorio del cuerpo

```
H1 (una sola vez)
├── Intro: 2 párrafos. El primero abre con la consecuencia de NO saber esto.
├── Caja «dato clave»: 3-4 cifras verificables en tarjetas
├── H2 sección
│   ├── H3 subsección  ← los H3 van INTERCALADOS, no solo en el FAQ
│   └── H3 subsección
├── H2 sección con pasos numerados
├── H2 con la tabla comparativa (activo diferencial)
├── Nota importante con fuente oficial
├── H2 con caja de interlink a herramientas
├── H2 «#TipAlegra» (funcionalidad real que resuelve el problema)
├── H2 «Preguntas frecuentes» + un H3 por pregunta del PAA
├── H2 «En resumen»
├── Bloque lead magnet con botón
└── H2 «Fuentes oficiales» con las fuentes y su institución
```

**Regla de H3:** al menos un H3 en tres secciones distintas del cuerpo. Un
artículo que solo tiene H3 en el FAQ se considera incompleto.

## 2. Componentes visuales

| Componente | Cuándo | Regla técnica |
|---|---|---|
| **Ficha de datos clave** | **siempre, después de la intro y antes del primer H2** | bloque `.ie-num`: cabecera azul con etiqueta aqua y 2-4 cifras. Sin verdes y sin `<h3>` dentro |
| Dato clave | opcional, si la ficha no basta | tarjetas con cifras que se puedan citar |
| Pasos | procesos | **inline-block, nunca grid** (WordPress lo colapsa) |
| Tabla | comparación real | `<figure>` con `overflow-x:auto` |
| Nota oficial | temas fiscales/legales | borde verde `#B0EE44` + enlace a la fuente |
| Interlink | siempre | caja azul con «👉 Te puede interesar» |
| #TipAlegra | si el producto resuelve | 🚀 + función real, sin promesas |
| En resumen | siempre | 👓 cierre con 4-6 viñetas |
| Lead magnet | siempre | caja azul con ✅ y botón verde |
| Fuentes oficiales | siempre | lista con institución y fecha de consulta |

### Regla de lead magnets: nunca prometer lo que no existe

Un CTA solo puede apuntar a un activo que **exista y responda 200** en el blog del
mercado. Está prohibido escribir «descarga el checklist» y enlazar a una página
genérica. Las herramientas y descargables reales viven en
`config/tools/<mercado>.json`, con su URL, qué hace y la fecha de verificación.

Si el artículo necesita un lead magnet que no existe, hay dos caminos legítimos:

1. sustituirlo por una herramienta real del mercado (calculadora, validador), o
2. desarrollarlo antes de publicarlo.

Lo que no se hace nunca es dejar la promesa en el texto y un enlace que no
cumple. Un CTA roto cuesta más que no tener CTA.

### Orden del cierre (no intercambiable)

```
… secciones y FAQ → comparativa → «En resumen» → CTA a herramienta real → fuentes oficiales
```

«En resumen» cierra la lectura, no la abre: nunca va antes de la comparativa ni
de las fuentes.

Paleta: `#18283F` azul · `#06ecd0` aqua · `#B0EE44` verde · `#dfe9ea` borde ·
`#2b3b48` texto. HTML semántico: `section`, `article`, `aside`, `figure`, `table`.

**Máximo 3 componentes de cuerpo** (dato clave, pasos, tabla, nota, tip,
interlink). «En resumen», lead magnet y fuentes no cuentan.

## 3. Reglas SEO

- Una sola H1; la keyword principal en title, meta, H1, primeros 150 caracteres
  y al menos un H2.
- Cada keyword secundaria aparece literalmente en el cuerpo.
- H3 nunca antes del primer H2. Sin encabezados vacíos ni duplicados.
- 1-4 enlaces internos del mismo mercado, con ancla descriptiva.
- Un solo bloque de FAQ.
- Acentuación correcta: la keyword cuenta igual con tilde y sin tilde.

## 4. Reglas AEO

- Un H3 por cada pregunta del People Also Ask, con la respuesta en la primera
  frase del párrafo siguiente.
- Cada respuesta debe poder leerse sola, sin el contexto del artículo.
- Las cifras que se citan en la respuesta llevan su fuente oficial.

## 5. Reglas de fuentes y cifras

- Toda afirmación fiscal o legal se apoya en una fuente oficial del país; la
  sección «Fuentes oficiales» lista institución y fecha de consulta.
- **Prohibido inventar cifras.** Si no hay dato oficial, no se escribe el dato.
- Si una cifra se actualiza, se interviene el artículo: no se deja conviviendo
  una cifra vieja con una nueva.
- El año del texto es el vigente. Un año anterior solo aparece dentro de una URL
  o citando un documento histórico.

## 6. Reglas de intervención (no negociable)

1. **La URL y el slug no cambian nunca.** El código no envía `slug` y la
   validación rechaza un borrador con slug distinto al publicado.
2. **No se elimina nada oficial**: ni enlaces a organismos, ni imágenes, ni
   infografías. Si la propuesta pierde una imagen del original, la aplicación se
   aborta.
3. Una intervención **no puede encoger** el artículo: ni menos palabras, ni
   menos H2 que lo publicado.
4. Respaldo íntegro antes de escribir; se relee y verifica después.
5. El título y la meta los gobierna Rank Math: no se tocan desde la API salvo
   petición explícita, porque puede empeorar el empaquetado del SERP.

## 7. Activo diferencial (no commodity)

Todo artículo debe aportar al menos uno de estos, y decirlo en el texto:

- tabla comparativa con datos oficiales,
- infografía propia,
- calculadora o plantilla,
- ejemplo numérico resuelto paso a paso.

Un artículo correcto pero replicable no cumple el estándar, aunque rankee.

## 8. Funnel y mezcla editorial

Cada entrada declara su etapa: **TOFU**, **MOFU** o **BOFU**. El motor la deduce de
la consulta y la contrasta con la que declara el modelo.

La producción se reparte en **40 % TOFU · 40 % MOFU · 20 % lead magnet**. El ciclo
lee lo ya producido para el mercado y empuja la casilla que va corta. Es un
empujón de prioridad, no un veto: una oportunidad mucho más fuerte sigue ganando.
Sin historial suficiente no se empuja nada, porque no habría base para elegir.

Una entrada cuenta como *lead magnet* cuando su botón apunta a una herramienta
real del catálogo del mercado, no a una página genérica.

## 9. Voz: al empresario, no a la pyme

Inteligencia Empresarial le habla **al empresario que decide** —dueño, CEO,
socio—, nunca al contador ni al operador administrativo. En el texto se dice «tu
empresa», no «tu pyme».

Los temas pueden coincidir con los de Siempre Al Día; **el ángulo no**. Cuando un
tema se cruza, el enfoque de IE se define por decisión de negocio —cuánto cuesta,
qué riesgo implica, qué se gana—, no por cumplimiento técnico.

## 10. Pruebas que lo hacen cumplir

`npm run check` verifica 17 reglas de estructura y SEO, más las de intervención:
slug inmutable, imágenes preservadas, extensión que no encoge.
