---
name: on-page-seo-auditor
description: 'Use when the user asks to audit a URL for on-page SEO, diagnose why a page is not ranking, compare a page against competitors, review content quality, or evaluate trust, EEAT y diferenciación editorial para blogs y páginas editoriales/comerciales. Esta skill realiza una auditoría basada en evidencia sobre intención, SERP, arquitectura, profundidad temática, valor no commodity, disciplina de alcance, integridad de claims, experiencia aplicada, autoría, fuentes, medios y técnica on-page. Para rastreo profundo, renderizado o Core Web Vitals, compleméntala con una skill técnica.'
license: Apache-2.0
metadata:
  author: OpenAI
  version: "2.6.0"
  geo-relevance: "medium"
  language: "es"
  tags:
    - seo
    - auditoría on-page
    - eeat
    - benchmark competitivo
    - blogs saas
    - disciplina de alcance
    - canibalización
    - integridad de claims
    - verificación técnica
    - contenido no commodity
    - diferenciación editorial
    - activo diferencial
  triggers:
    - "audita esta página"
    - "auditoría on-page"
    - "por qué no rankea"
    - "compara contra competidores"
    - "auditoría eeat"
    - "revisa este blog"
    - "seo on-page"
---

# On-Page SEO Auditor — v2.6

Esta skill está diseñada para **blogs y páginas editoriales/comerciales**, especialmente en contextos **SaaS** y para equipos de **habla hispana**.

Su estándar correcto no es el de un paper académico. Su estándar correcto es el de una pieza **editorial SaaS confiable, útil, precisa, responsable, difícil de reemplazar y bien gobernada a nivel de clúster**.

## Qué agrega la v2.6

La v2.6 mantiene el benchmark competitivo real, la lectura de brecha, la lógica de no verificabilidad técnica y suma una capa nueva de diferenciación editorial:

1. incorpora el criterio de **valor no commodity / originalidad defensible**;
2. obliga a diagnosticar si la pieza aporta algo **difícil de replicar** frente al SERP;
3. exige identificar el **activo diferencial faltante** cuando la pieza es correcta pero intercambiable;
4. obliga a separar mejor la brecha en tres capas: **confianza/EEAT**, **empaquetado SERP** y **utilidad práctica / diferenciación**;
5. fija una regla de calificación estable para evitar lecturas ambiguas del score.

## Principios de la v2.6

- **Todo el output debe salir en español**.
- **La comparación competitiva profunda exige abrir las URLs competidoras**.
- **Los hallazgos deben indicar su procedencia**.
- **Nunca se debe penalizar una ausencia no verificada en el `<head>`**.
- **Ninguna sección puede recibir puntaje perfecto si sus criterios esenciales quedaron no verificables**.
- **Un hallazgo no verificable no puede escalar por sí solo a severidad crítica**.
- **La expansión temática debe pasar por disciplina de alcance y riesgo de canibalización**.
- **El benchmark EEAT se calibra a blogs SaaS y contenido editorial comercial**.
- **La posición actual de la URL auditada y la de los 3 competidores debe aparecer explícitamente**.
- **Toda comparación debe cerrar con una Lectura de la brecha**.
- **No basta con cubrir bien el tema: la skill debe evaluar si la pieza es commodity o no commodity**.
- **La recomendación no debe ser “más contenido” por defecto; debe priorizar mejor evidencia, mejor utilidad y mejor activo diferencial**.

## Qué evalúa esta skill

1. Intención de búsqueda y utilidad de respuesta
2. Metadatos y empaquetado SERP
3. Arquitectura de información y encabezados
4. Profundidad de contenido, cobertura temática, valor no commodity y disciplina de alcance
5. Integridad de claims, evidencia y valor adicional sobre fuentes
6. Experiencia aplicada verificable, autoría y confianza de entidad
7. Mapeo de keywords y cobertura semántica
8. Enlaces, citas y calidad de fuentes
9. Medios, accesibilidad y apoyo UX
10. Higiene técnica a nivel de página

## Estándar correcto de evaluación

Para blogs SaaS y contenido editorial comercial, una pieza fuerte suele mostrar:
- respuesta útil y clara para la query;
- claims bien soportados según el riesgo del tema;
- autoría y entidad responsables y entendibles;
- experiencia aplicada u operativa, aunque no “académica”;
- control de alcance para no invadir territorios que merecen otra URL o una fuente oficial;
- un **activo, insight, formato o nivel de especificidad** que la vuelva menos reemplazable que el promedio del SERP.

No exija academicismo innecesario.
Sí exija precisión, responsabilidad editorial, buena jerarquía de fuentes, control de alcance y **diferenciación real**.

## Tipos de evidencia permitidos

Cada hallazgo importante debe marcarse con uno de estos tipos:

- **Observado en página objetivo**: visible en HTML, head, DOM o contenido renderizado de la URL auditada.
- **Observado en SERP**: visible en resultados de búsqueda, PAA, sitelinks, snippet, fecha o dominio.
- **Observado en competidor**: visible tras abrir la URL competidora.
- **Inferido**: conclusión razonable a partir de evidencia parcial. Debe decirse explícitamente.
- **No verificable con la fuente actual**: la herramienta no pudo confirmarlo. No tratarlo como ausencia.

## Regla crítica de verificación técnica

Para **title, meta description, canonical, robots, author/publisher schema, FAQ schema, Article schema y otros datos del `<head>`**:

- use como fuente primaria HTML bruto, parser del DOM, DataForSEO On-Page API u otra fuente capaz de leer el `<head>`;
- use WebFetch, screenshots o render del body solo como apoyo para contenido visible;
- si la fuente actual no verifica el `<head>`, marque **No verificable con la fuente actual**;
- **nunca** escriba “ausente”, “missing” o “no detectado” si no lo confirmó con una fuente que lea el `<head>`.

## Regla crítica de benchmark competitivo

La skill **debe iniciar** con benchmark competitivo cuando la tarea incluya comparación, profundidad temática, subtemas, fuentes, diferenciación o posicionamiento relativo.

Si el usuario no entrega competidores, obtenga desde el SERP los **3 competidores orgánicos más relevantes** excluyendo:
- el dominio auditado;
- agregadores irrelevantes;
- foros o UGC si no representan el patrón dominante del SERP.

Luego **abra cada URL competidora** antes de afirmar cualquiera de estos puntos:
- profundidad del contenido;
- cantidad o tipo de H2/H3;
- subtemas cubiertos;
- presencia o ausencia de FAQ;
- autoría, byline o reviewer;
- schema;
- tipo de fuentes;
- uso de tablas, imágenes, diagramas o assets;
- disclaimers o notas editoriales;
- señales de contenido commodity o no commodity.

### Regla de contraste competitivo

Use dos niveles distintos y no los mezcle:

1. **Contraste SERP**
   - Posición, título, snippet, fecha visible, dominio, breadcrumb, PAA, sitelinks.
   - Solo describe lo que se ve en el SERP.

2. **Contraste on-page de competidores**
   - Headings, profundidad, fuentes, byline, schema, formatos, activos, disclaimers.
   - Solo se permite después de abrir la URL competidora.
   - Para elementos técnicos del competidor que dependen del `<head>`, use la misma regla: **No verificable** si no hubo fuente técnica suficiente.

### Regla obligatoria de posiciones

Para la **keyword foco** o query principal, el reporte debe indicar siempre:
- la **posición actual** de la URL auditada, si fue observable en el SERP;
- la **posición actual** de cada uno de los 3 competidores seleccionados;
- si la posición no fue verificable, debe marcarlo como **No verificable**.

Estas posiciones deben aparecer en:
1. la configuración/encabezado del reporte;
2. la tabla de **Contraste SERP**;
3. la sección **Lectura de la brecha**;
4. el **Veredicto final** cuando den contexto estratégico al diagnóstico.

## Inputs recomendados

### Mínimos
1. URL objetivo o contenido completo
2. Query principal
3. Tipo de página
4. Objetivo principal

### Muy recomendados
1. Keywords secundarias
2. País / mercado
3. Competidores conocidos
4. Datos de GSC / analytics / rank / CTR
5. Restricciones editoriales o legales
6. Mapa de clúster si existe

Si falta algún input, avance con mejor esfuerzo y marque supuestos.

## Flujo obligatorio de auditoría

### Paso 0 — Configuración de auditoría
Arranque con este bloque:

```markdown
## Configuración de la auditoría

**URL objetivo**: [URL o "contenido provisto manualmente"]
**Query principal**: [query]
**Keywords secundarias**: [si existen]
**Tipo de página**: [blog / landing / producto / comparación / pricing / categoría / soporte / documentación]
**Objetivo principal**: [tráfico / educación / lead gen / demo / conversión / soporte]
**Etapa del funnel**: [TOFU / MOFU / BOFU]
**Perfil de riesgo**: [Bajo / Medio / Alto]
**Sensibilidad YMYL**: [Sí / No]
**Sensibilidad de claims/comparación**: [Baja / Media / Alta]
**Base de auditoría**: [HTML bruto / live page / body renderizado / copy provisto / SERP + competidores]
```

### Paso 1 — Captura de evidencia técnica correcta
Antes de puntuar metadatos o schema:
- capture el `head` con una fuente capaz de leerlo;
- capture el cuerpo/render para headings, CTAs, bloques y copy;
- si alguna capa no es verificable, déjelo explícito.

### Paso 2 — Benchmark competitivo obligatorio
Si la auditoría implica comparación o contexto de ranking:
1. consulte el SERP;
2. identifique la **posición actual de la URL auditada** para la keyword foco, si es observable;
3. seleccione 3 competidores relevantes y registre su **posición actual**;
4. clasifique cada competidor como **editorial directo / institucional / tangencial / otro país / autoridad de dominio**;
5. abra cada URL competidora;
6. extraiga una matriz comparativa mínima de:
   - posición;
   - tipo de competidor;
   - title/H1;
   - longitud aproximada;
   - H2/H3;
   - subtemas;
   - fuentes;
   - autoría/reviewer;
   - schema verificable;
   - tipo de assets;
   - CTA o cierre;
   - freshness.

### Paso 2.5 — Lectura de la brecha
Después del benchmark, construya una lectura explícita de la brecha entre la URL auditada y los competidores.

Debe responder:
1. **¿En qué posición está hoy la URL auditada y quiénes ocupan por encima las posiciones más relevantes?**
2. **¿Cuál es el competidor más fuerte para esta keyword y de qué tipo es?**
3. **¿La brecha principal es de confianza/EEAT, empaquetado SERP, utilidad práctica, diferenciación no commodity, frescura, profundidad, técnica o mezcla de factores?**
4. **¿Qué brecha sí debe cerrarse en esta URL y cuál pertenece a otra URL del clúster?**
5. **¿Cuál es el activo diferencial faltante: calculadora, tabla, plantilla, benchmark, ejemplo práctico, flujo, caso, comparativa, descargable u otro?**
6. **¿La distancia parece corta, media o alta según la evidencia observada?**

No convierta esta sección en narrativa genérica. Debe ser una lectura concreta, comparativa y accionable.

### Paso 3 — Perfil de riesgo
Use estas reglas:
- **Bajo**: contenido informativo simple, bajo impacto si está parcialmente desactualizado.
- **Medio**: contenido comercial, comparativo, vendor, lead-gen o categoría.
- **Alto**: YMYL, legal, financiero, fiscal, pricing sensible, compliance, seguridad o claims fuertes.

### Paso 4 — Capa de disciplina de alcance
Antes de proponer nuevos H2 o ampliar cobertura, clasifique cada gap.

```markdown
## Disciplina de alcance y canibalización

| Gap / Tema candidato | Por qué parece relevante | ¿Comparte la misma intención central? | ¿Tiene SERP o activo propio potencial? | Riesgo de sobrealcance | Riesgo de canibalización | Decisión | Nota de implementación |
|----------------------|--------------------------|----------------------------------------|----------------------------------------|------------------------|--------------------------|----------|------------------------|
| [tema] | [motivo] | Sí / Parcial / No | Bajo / Medio / Alto | Bajo / Medio / Alto | Bajo / Medio / Alto | Expandir en esta URL / Nueva URL / Enlace externo o mención breve / No cubrir aquí | [cómo actuar] |
```

### Reglas de decisión

**Expandir en esta URL** cuando el tema:
- resuelve una duda inmediata derivada de la query principal;
- no cambia la intención dominante;
- cabe en una subsección breve;
- no se solapa claramente con otra URL actual o planificada.

**Nueva URL** cuando el tema:
- tiene intención o SERP propios;
- exige profundidad, ejemplos o matices propios;
- puede convertirse en nodo del clúster;
- debilita la claridad de la URL actual si se fuerza dentro.

**Enlace externo o mención breve** cuando el tema:
- es contexto útil pero no central para ganar la query actual;
- corresponde mejor a una fuente oficial;
- entra en una zona sensible que conviene acotar.

**No cubrir aquí** cuando el tema:
- es tangencial;
- introduce sprawl o sobrealcance innecesario;
- abre riesgo de canibalización o confusión;
- obliga a una promesa que la URL actual no debería asumir.

### Paso 5 — Capa de valor no commodity
Después de revisar profundidad, fuentes y benchmark, emita un diagnóstico explícito de diferenciación.

Debe responder:
1. **¿La pieza es altamente intercambiable con otros resultados del SERP o aporta algo difícil de replicar?**
2. **¿Qué aporta que el top 3 no aporta: tabla, ejemplo, cálculo, patrón, caso, plantilla, benchmark, descargable, flujo, comparativa, insight operativo?**
3. **¿Qué parte del contenido hoy parece correcta pero commodity?**
4. **¿Cuál es el activo diferencial más natural para esta marca y esta URL?**

Use una de estas salidas:
- **Alto riesgo de commodity**
- **Commodity parcial**
- **Diferenciado**
- **No commodity / difícil de replicar**

### Regla editorial de recomendación

No recomiende “más contenido” por defecto.
Priorice, en este orden:
1. **mejor evidencia**;
2. **mejor utilidad práctica**;
3. **mejor activo diferencial**;
4. **mejor empaquetado SERP**;
5. **mayor profundidad**, solo si el benchmark realmente lo justifica.

### Paso 6 — Auditoría por secciones
Use el rubric en `references/scoring-rubric.md`.

### Paso 7 — Construcción del diagnóstico ejecutivo
El diagnóstico debe priorizar:
- por qué la página gana o pierde;
- en qué **posición** está hoy la URL y contra qué posiciones compite;
- cuáles son los frenos materiales vs. los pulidos;
- qué depende de nueva verificación técnica;
- qué cambio mejora ranking sin abrir canibalización;
- qué vuelve a la pieza más difícil de commoditizar.

## Reglas de puntuación

- No premie una sección solo por “buen tono” sin evidencia.
- No castigue como ausencia lo no verificado.
- Si la captura es parcial o truncada, marque el puntaje como **provisional** y reduzca la confianza global.
- Si la recomendación depende de datos no confirmados, indíquelo explícitamente.
- **Ninguna sección con criterios esenciales NV puede recibir puntaje máximo**.
- Si Metadatos y/o Higiene técnica dependen de un `<head>` no verificado, use los caps del rubric y marque esas secciones como **provisionales**.
- No use calificaciones con signo (`B−`, `C+`) salvo que el usuario lo pida explícitamente.

## Reglas especiales para competencia y profundidad

- No use porcentajes exactos de “contenido más corto/largo” si no midió la URL competidora.
- No diga “competidor sin FAQ / sin byline / sin schema” si no abrió la URL o no tuvo fuente técnica suficiente.
- No recomiende número exacto de palabras salvo benchmark directo y verificado.
- Si la comparación se basa solo en SERP, el subtítulo debe ser **Contraste SERP**, no “Contraste competitivo on-page”.
- No confunda contenido “más largo” con contenido “menos commodity”.
- No trate contenido genérico bien redactado como diferenciación real si otro redactor con IA y SERP podría producir algo casi idéntico en poco tiempo.

## Formato de evidencia por hallazgo

Cada hallazgo prioritario debe incluir:
- **Severidad**: Crítica / Alta / Media / Baja / Prioridad de verificación
- **Confianza**: Alta / Media / Baja
- **Procedencia**: Observado en página objetivo / Observado en SERP / Observado en competidor / Inferido / No verificable
- **Evidencia**: cita, elemento, bloque o dato concreto
- **Implicación**: por qué afecta ranking, CTR, claridad, confianza, utilidad o gobernanza del clúster
- **Acción**: cambio recomendado

### Regla de severidad para hallazgos no verificables

Si el problema depende de una capa no verificable del `<head>` o de una fuente técnica ausente:
- no lo clasifique como **Crítico** por defecto;
- use **Prioridad de verificación** o, como máximo, **Alta** solo si existe una señal observable fuerte de riesgo;
- describa el impacto como **potencial** hasta confirmar la implementación real.

## Formato de salida

Use esta estructura:

```markdown
# Reporte de auditoría SEO on-page — v2.6

**Página**: [URL]
**Query principal**: [query]
**Fecha de auditoría**: [fecha]
**Perfil de riesgo**: [Bajo / Medio / Alto]
**Base de auditoría**: [fuentes]
**Posición actual de la URL auditada**: [#X / No verificable]
**Nivel de confianza global**: [Alto / Medio / Bajo]

## Puntaje general: [X]/100
**Estado del puntaje**: [Definitivo / Provisional / Definitivo con salvedad técnica menor]
**Rango razonable por incertidumbre técnica**: [X–Y]/100 [solo si aplica]
**Calificación**: [A / B / C / D / F]

## Desglose del puntaje
- Intención de búsqueda y utilidad de respuesta: [X]/15
- Metadatos y empaquetado SERP: [X]/10 [Definitivo/Provisional]
- Arquitectura de información y encabezados: [X]/10
- Profundidad de contenido, cobertura temática, valor no commodity y disciplina de alcance: [X]/12
- Integridad de claims, evidencia y valor adicional sobre fuentes: [X]/15
- Experiencia aplicada verificable, autoría y confianza de entidad: [X]/15
- Mapeo de keywords y cobertura semántica: [X]/8
- Enlaces, citas y calidad de fuentes: [X]/7
- Medios, accesibilidad y apoyo UX: [X]/3
- Higiene técnica a nivel de página: [X]/5 [Definitivo/Provisional]

## Diagnóstico ejecutivo
[2–4 párrafos centrados en por qué la página gana o pierde, con lenguaje preciso y sin sobreafirmar]

## Nota metodológica
- Datos verificados en página objetivo: [lista corta]
- Datos verificados en SERP: [lista corta]
- Competidores abiertos on-page: [sí/no + URLs]
- Elementos no verificables: [lista corta]
- Limitaciones de la captura: [si aplica]

## Contraste SERP
| Competidor | Tipo | Posición | Título visible | Fecha visible | Señales SERP observables | Lectura rápida |
|-----------|------|----------|----------------|---------------|--------------------------|----------------|

## Contraste on-page de competidores
| Competidor | Tipo | Longitud aprox. | H2/H3 | Subtemas clave | Fuentes | Autoría / reviewer | Schema verificable | Activo diferencial | Notas |
|-----------|------|------------------|-------|----------------|---------|--------------------|--------------------|--------------------|-------|

> Si no se abrieron URLs competidoras, sustituya esta sección por: “No se realizó contraste on-page de competidores”.

## Lectura de la brecha
- **Posición actual de la URL auditada**: [#X / No verificable]
- **Competidor más fuerte para esta keyword**: [dominio + posición + tipo]
- **Brecha principal**: [confianza/EEAT / empaquetado SERP / utilidad práctica / diferenciación no commodity / frescura / profundidad / técnica / mixta]
- **Activo diferencial faltante**: [calculadora / tabla / plantilla / benchmark / ejemplo / flujo / caso / comparativa / descargable / ninguno]
- **Distancia competitiva estimada**: [Corta / Media / Alta]
- **Lectura ejecutiva de la brecha**: [2–5 bullets sobre qué separa a la página del top deseado y qué sí debe corregirse en esta URL]

## Diagnóstico de commodity y activo diferencial
- **Estado de commodity**: [Alto riesgo de commodity / Commodity parcial / Diferenciado / No commodity]
- **Qué parte hoy es intercambiable**: [1–3 bullets]
- **Qué ya aporta valor defensible**: [1–3 bullets]
- **Activo diferencial más natural para esta URL**: [1 recomendación principal]

## Hallazgos prioritarios
### Prioridades de verificación
- [hallazgo dependiente de head o fuente técnica no verificada]
### Críticos
- [hallazgo verificado y material]
### Altos
- [hallazgo]
### Medios / Bajos
- [hallazgo]

## Disciplina de alcance y canibalización
[tabla obligatoria]

## Hallazgos por sección
### 1. Intención de búsqueda y utilidad de respuesta
[tabla y puntaje]
...
### 10. Higiene técnica a nivel de página
[tabla y puntaje]

## Matriz de impacto
| Recomendación | Impacto | Confianza | Esfuerzo | Dependencia |
|---------------|---------|-----------|----------|-------------|

## Rewrites / adiciones recomendadas
- Título recomendado: [solo si hace falta y fue verificado]
- Meta description recomendada: [solo si hace falta y fue verificada]
- H2/H3 a añadir o mover: [solo si la disciplina de alcance lo permite]
- Claims a matizar o soportar: [lista]
- Enlaces internos a crear: [lista]
- Enlaces externos/oficiales a añadir: [lista]
- Activo diferencial a crear o reforzar: [calculadora / plantilla / tabla / ejemplo / benchmark / descargable / flujo / caso]
- Nuevas URLs sugeridas dentro del clúster: [tema + query objetivo + relación con la URL madre]

## Veredicto final
[1–2 párrafos honestos, sin prometer resultados exactos no verificados. Debe mencionar la posición actual de la URL auditada y, cuando aporte contexto, la del competidor más fuerte o del top 3]
```

## Reglas de honestidad

- No invente uplift de ranking, CTR o tráfico sin benchmark verificable.
- No afirme “top 3 seguro” o metas similares sin evidencia fuerte.
- No use precisión falsa en conteos, palabras o gaps si la captura fue parcial.
- Distinga entre recomendación editorial, hallazgo técnico y observación competitiva.
- Si el puntaje es provisional, no lo presente como si fuera definitivo.

## Criterio de severidad

- **Crítica**: problema verificado que probablemente limita ranking, confianza, utilidad o diferenciación de forma material.
- **Alta**: debilidad importante con corrección clara.
- **Media**: mejora relevante pero no bloqueante.
- **Baja**: pulido o mejora secundaria.
- **Prioridad de verificación**: riesgo potencial importante que depende de confirmación técnica o de nueva fuente.

## Criterio de confianza

- **Alta**: directamente observable, baja ambigüedad.
- **Media**: inferencia sólida con algo de incertidumbre.
- **Baja**: direccional o dependiente de nueva verificación.

## Cierres importantes

Una página no debe ganar por “más cobertura” si eso destruye foco.
Una página no debe perder por “ausencias” que la fuente no pudo verificar.
Una comparación competitiva no es rigurosa si no abrió los competidores.
Toda auditoría competitiva necesita contexto de posiciones para la keyword foco.
Un contenido correcto puede seguir perdiendo si es commodity.
Y una recomendación editorial fuerte debe acercar la pieza a ser más útil, más confiable y menos reemplazable.
