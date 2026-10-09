# Rúbrica de puntuación — On-Page SEO Auditor v2.6

Esta rúbrica está alineada con la plantilla de salida de la v2.6.
Todos los conceptos, criterios y gates están en español.

## Regla general

- Puntúe solo con evidencia verificable.
- Si un criterio depende del `<head>` y no fue posible verificarlo, márquelo **NV** (No verificable) y no lo trate como ausencia.
- Si la captura de la página fue parcial, indique **puntaje provisional**.
- Ninguna sección con criterios esenciales **NV** puede recibir puntaje máximo.
- La **posición actual** de la URL auditada y la de los 3 competidores debe aparecer cuando la auditoría incluya contexto de ranking.
- El reporte debe incluir una **Lectura de la brecha** y un **Diagnóstico de commodity y activo diferencial**.

## Regla transversal de caps por no verificabilidad

- Si una sección tiene **1 criterio esencial NV**, no puede recibir el 100% de su puntaje.
- Si una sección tiene **2 o más criterios esenciales NV**, trate la sección como **provisional**.
- En secciones altamente dependientes del `<head>` aplique además los caps específicos descritos abajo.

## 1) Intención de búsqueda y utilidad de respuesta (15)

| Criterio | Puntos | Guía |
|----------|--------|------|
| La promesa del título/H1 coincide con lo que entrega la página | 3 | La página cumple la expectativa creada por su promesa principal |
| La respuesta principal aparece temprano | 3 | El usuario obtiene orientación rápida sin scroll excesivo |
| El formato encaja con la intención de la query | 3 | Guía, comparativa, tutorial, landing, FAQ, etc. |
| Las subintenciones principales están cubiertas | 3 | La página resuelve el abanico principal de dudas de esa búsqueda |
| El cierre y siguiente paso encajan con el funnel | 3 | Conclusión, CTA o siguiente acción coherentes |

## 2) Metadatos y empaquetado SERP (10)

| Criterio | Puntos | Guía |
|----------|--------|------|
| El title se alinea con la intención | 2 | No promete otra cosa |
| La keyword principal aparece de forma natural | 1 | No forzada |
| El title es distintivo y competitivo | 2 | Se diferencia en SERP |
| Longitud del title razonable | 1 | Sin truncado evidente |
| La meta description resume bien la página | 2 | Solo si fue verificada en el `<head>` |
| La meta aporta razón de clic | 1 | Claridad, utilidad o diferenciador |
| El empaquetado SERP está bien presentado | 1 | Snippet, fecha, año, PAA, sitelinks, etc. |

### Cap de calibración
Si title o meta description no fueron verificables en el `<head>`, esta sección queda **provisional** y no puede superar **6/10**.

## 3) Arquitectura de información y encabezados (10)

| Criterio | Puntos | Guía |
|----------|--------|------|
| H1 único y descriptivo | 2 | Claro, específico, coherente |
| Jerarquía lógica H2/H3/H4 | 3 | Flujo entendible, sin saltos absurdos |
| Encabezados conectados a tareas/subintenciones | 2 | Los H2 responden preguntas reales |
| Encabezados específicos, no genéricos | 2 | Evita “Introducción”, “Conclusión”, etc. si no aportan |
| Baja duplicación / baja contaminación semántica | 1 | Evita repetir el mismo bloque o contaminar con template |

## 4) Profundidad de contenido, cobertura temática, valor no commodity y disciplina de alcance (12)

| Criterio | Puntos | Guía |
|----------|--------|------|
| La profundidad es adecuada al tipo de query | 2 | Ni superficial ni inflada sin necesidad |
| Los subtemas principales están cubiertos | 2 | Cubre el core real del SERP |
| Hay especificidad útil | 2 | Ejemplos, tablas, pasos, criterios, definiciones |
| Existe valor no commodity u originalidad defensible | 3 | Aporta algo menos reemplazable: ejemplo, flujo, activo, patrón, caso, benchmark, descargable, calculadora |
| El formato mejora comprensión | 1 | Tablas, listas, comparativas, FAQ, callouts |
| La cobertura evita relleno o repetición | 1 | Sin inflación artificial |
| La disciplina de alcance está bien resuelta | 1 | No absorbe gaps que merecen otra URL o link-out |

### Regla de canibalización
Si la recomendación principal empuja varios subtemas con intención distinta dentro de la misma URL sin justificarlo, no otorgue puntaje completo en esta sección.

### Regla de commodity
Una página puede ser correcta pero seguir siendo commodity.
Si el contenido es fácilmente replicable por un redactor con IA + SERP y no aporta valor defensible, no otorgue puntaje completo en el criterio de **valor no commodity**.

## 5) Integridad de claims, evidencia y valor adicional sobre fuentes (15)

| Criterio | Puntos | Guía |
|----------|--------|------|
| Los claims sensibles están soportados | 4 | Especialmente YMYL, legales, fiscales, pricing, comparaciones |
| La calidad de fuente es adecuada al riesgo | 3 | Primarias, oficiales o muy confiables |
| Los claims están bien cualificados | 2 | Evita absolutos inseguros u overclaiming |
| La vigencia es visible o razonable | 2 | Fecha, actualización o lógica de frescura |
| Hay valor adicional sobre las fuentes citadas | 2 | No solo reescribe: aterriza, explica, traduce, ejemplifica o resuelve mejor |
| Hay consistencia interna y límites editoriales | 2 | Sin contradicciones relevantes ni cruces irresponsables |

## 6) Experiencia aplicada verificable, autoría y confianza de entidad (15)

| Criterio | Puntos | Guía |
|----------|--------|------|
| Demuestra experiencia aplicada u operativa verificable | 4 | Detalles de proceso, matices, errores frecuentes, implementación, trade-offs |
| Autoría visible y clara | 2 | Persona o entidad accountable |
| Credenciales ajustadas al riesgo del tema | 3 | No académicas por defecto; sí pertinentes |
| Entidad responsable clara | 2 | Marca/editorial visibles |
| Transparencia editorial suficiente | 2 | Fecha, revisión, metodología, disclaimers cuando corresponden |
| Gaps de confianza limitados | 2 | Sin señales fuertes de descuido o sobrepromesa |

### Gate de riesgo alto / YMYL
Si la página es de riesgo alto y esta sección queda por debajo de **8/15**, la calificación final no puede superar **C**.

## 7) Mapeo de keywords y cobertura semántica (8)

| Criterio | Puntos | Guía |
|----------|--------|------|
| La keyword principal está asignada a la URL correcta | 2 | Buena exclusividad temática |
| Está presente en ubicaciones estratégicas de forma natural | 2 | Title, H1, slug, intro, etc. |
| Los secundarios están bien representados | 2 | Sin intent drift |
| La cobertura semántica es adecuada y no forzada | 2 | Vocabulario del tema, no stuffing |

## 8) Enlaces, citas y calidad de fuentes (7)

| Criterio | Puntos | Guía |
|----------|--------|------|
| Los enlaces internos ayudan a la tarea o al clúster | 2 | Descubrimiento y profundidad útiles |
| Los anchors internos son descriptivos | 1 | Claridad de destino |
| Las citas externas aportan confianza | 2 | Evidencia real, no relleno |
| El mix de fuentes es adecuado al riesgo | 1 | Más exigente en YMYL |
| No se observan links rotos o de bajo valor | 1 | Si no es verificable, marque NV |

### Regla de template/chrome
Si el conteo de enlaces externos parece contaminado por navegación, footer o chrome del sitio, no lo eleve a severidad alta sin separar primero **cuerpo editorial vs. template**.

## 9) Medios, accesibilidad y apoyo UX (3)

| Criterio | Puntos | Guía |
|----------|--------|------|
| Los medios aclaran el tema | 1 | Imágenes, tablas, diagramas útiles |
| El alt text es funcional donde corresponde | 1 | Descriptivo para imágenes de contenido |
| Los soportes visuales reducen ambigüedad | 1 | Tablas, diagramas, screenshots, etc. |

## 10) Higiene técnica a nivel de página (5)

| Criterio | Puntos | Guía |
|----------|--------|------|
| URL limpia y descriptiva | 1 | Clara, legible, coherente |
| Canonical correcto | 1 | Solo si fue verificado |
| Indexabilidad aparentemente sana | 1 | Sin señales visibles de conflicto |
| Bloqueadores móviles/UX limitados | 1 | Solo lo observable |
| Schema relevante presente o claramente faltante | 1 | Solo con fuente capaz de verificarlo |

### Cap de calibración
Si canonical y/o schema no fueron verificables desde una fuente técnica suficiente, esta sección queda **provisional** y no puede superar **3/5**.

## Interpretación de calificaciones

| Puntaje | Calificación | Lectura |
|---------|--------------|---------|
| 90–100 | A | Paquete on-page fuerte, listo para competir con ajustes finos |
| 80–89 | B | Página sólida con gaps relevantes pero corregibles |
| 70–79 | C | Competente, pero todavía inconsistente en varios frentes |
| 60–69 | D | Debilidades materiales; requiere rework importante |
| <60 | F | Base estructural débil |

### Regla de calificación
- No use **A- / B+ / C-** salvo que el usuario lo pida.
- Si el puntaje es **provisional**, mantenga la letra pero aclare el estado del score.

## Gates adicionales

### Gate de integridad de claims
Si una página de riesgo alto tiene **Integridad de claims, evidencia y valor adicional sobre fuentes < 8/15**, la calificación final no puede superar **C**.

### Gate de benchmark competitivo
Si el reporte incluye afirmaciones sobre profundidad, headings, subtemas, fuentes, autoría, schema o diferenciación de competidores sin haber abierto sus URLs, reduzca la **confianza global** y corrija el reporte a:
- **Contraste SERP** solamente; o
- benchmark on-page real tras abrir competidores.

### Gate de contexto de posiciones y brecha
Si la auditoría trata de ranking, competencia o comparación:
- debe incluir la **posición actual** de la URL auditada para la keyword foco, si fue observable;
- debe incluir la **posición** de los 3 competidores seleccionados;
- debe incluir una **Lectura de la brecha** que traduzca el benchmark en una conclusión accionable.
Si falta ese contexto, reduzca la **utilidad estratégica del reporte** aunque el resto del diagnóstico sea correcto.

### Gate de valor no commodity
Si el análisis competitivo muestra que la pieza es correcta pero intercambiable y sin activo diferencial claro:
- marque el estado como **Alto riesgo de commodity** o **Commodity parcial**;
- no recomiende solo “más palabras”; y
- refleje esa brecha en la Lectura de la brecha y en la Matriz de impacto.

### Gate de no verificabilidad técnica
Si el `<head>` de la página objetivo no fue verificado:
- marque **Estado del puntaje: Provisional**;
- entregue un **rango razonable** además del puntaje base;
- no use lenguaje de certeza sobre meta, canonical, robots o schema.

### Gate de captura parcial
Si luego de la auditoría se detecta que la página fue truncada o subcapturada de forma material, marque:
- **Estado del puntaje: Provisional**
- **Confianza global: Media o Baja**
- y evite conteos exhaustivos presentados como definitivos.

### Gate de severidad para riesgos técnicos no verificados
Un problema no verificable del `<head>` no puede entrar como **Crítico** solo por ausencia de evidencia.
Debe clasificarse como:
- **Prioridad de verificación**; o
- **Alta** únicamente si existe una señal observable fuerte de impacto.
