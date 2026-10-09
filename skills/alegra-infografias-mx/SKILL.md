---
name: alegra-infografias-mx
description: Crea o adapta infografías narrativas de Alegra para México con la línea visual aprobada de Inteligencia Empresarial: formato cuadrado, jerarquía editorial, ilustración contextual, secuencia visual y cierre institucional mexicano. Usar cuando el usuario pida una infografía, pieza educativa visual o resumen gráfico para Alegra México. No usar para otros países ni para piezas que deban seguir una campaña visual distinta.
---

# Infografías narrativas de Alegra México

Produce piezas reconocibles como una misma familia, aunque cambien el tema, la historia y el número de bloques. Usa `imagegen` para generar o editar la imagen y consulta `alegra-base` para voz, marca y terminología.

## Antes de diseñar

1. Define el objetivo en una frase: qué debe entender o hacer la persona al terminar.
2. Extrae solo las ideas imprescindibles. Si el insumo es largo, conviértelo en una historia de 3 a 5 momentos; no intentes resumir cada sección.
3. Verifica datos fiscales o regulatorios actuales antes de afirmarlos. En México usa SAT, CFDI, RFC, IVA, ISR o complemento de pago según corresponda; nunca mezcles autoridades o términos de otros países.
4. Lee [references/sistema-visual.md](references/sistema-visual.md). Inspecciona las imágenes de `assets/` cuando necesites recordar la composición aprobada.

## Arquitectura narrativa

Construye una lectura descendente con esta lógica flexible:

- **Promesa:** título breve y orientado al beneficio.
- **Contexto:** una frase que plantee el problema o contraste.
- **Explicación visual:** escena humana, comparación, ruta o metáfora pertinente al tema.
- **Acción:** 3 a 5 pasos, decisiones o claves con verbos activos.
- **Cierre:** una conclusión útil y memorable; evita repetir el título.
- **Firma:** fuente y lockup institucional de Alegra + Inteligencia Empresarial + México.

No fuerces pasos numerados cuando una comparación, cronología o diagrama explique mejor el tema. Conserva siempre una progresión narrativa clara.

## Economía del texto

- Título: máximo 8 palabras.
- Subtítulo: máximo 12 palabras.
- Frase de contexto: máximo 20 palabras.
- Cada bloque: título de 2 a 5 palabras y apoyo de hasta 12 palabras.
- Máximo 70 palabras visibles, salvo que el usuario solicite una guía detallada.
- Una idea por bloque. Prefiere verbos: revisa, cobra, factura, registra, compara, decide.
- Evita párrafos, definiciones largas, jerga sin explicar, promesas absolutas y texto ornamental.

## Producción

- Formato predeterminado: 1080 × 1080 px, PNG.
- Mantén 70 px de margen seguro en todos los lados.
- Usa como referencia principal `assets/referencia-cierre-contable-fiscal-mexico.jpg`; úsala para lenguaje visual y composición, no para copiar contenido.
- Usa `assets/ejemplo-anticipo-clientes-mexico.png` como prueba de aplicación del sistema.
- Indica a imagegen el texto final exacto. Pide que no invente etiquetas, cifras, sellos ni logotipos.
- Si existen logos oficiales suministrados, consérvalos sin redibujarlos. Si solo hay un lockup dentro de una referencia, pide mantenerlo visualmente y revisa legibilidad y fidelidad antes de entregar.
- Después de generar, comprueba dimensiones, ortografía, contraste, jerarquía, márgenes y lectura en miniatura. Corrige cualquier texto ilegible o logo deformado.
- Si imagegen entrega otra medida cuadrada, redimensiona mecánicamente a 1080 × 1080 con interpolación de alta calidad.

## Variación controlada

Mantén constantes el encabezado oscuro, la paleta, la tipografía, el tratamiento de tarjetas, la familia de iconos y el pie institucional. Varía la ilustración central, la metáfora, la retícula y el ritmo según el tema. La pieza debe sentirse parte de la colección, no una duplicación de la anterior.

## Entrega

Guarda el PNG final en la carpeta de entregables de la tarea con un nombre descriptivo. Muestra la imagen y enlaza el archivo. Resume en una frase la historia visual elegida.
