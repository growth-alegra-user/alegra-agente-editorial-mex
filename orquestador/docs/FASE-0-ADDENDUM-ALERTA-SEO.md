# Adenda a Fase 0 — La capa que faltaba: "Alerta SEO"

**Fecha:** 28 de octubre de 2026
**Archivo leído:** `C:\Users\ferna\.codex\automations\monitoreo-seo-aeo-ie-mexico\automation.toml`
**Tamaño:** 7.510 B · **Estado:** `ACTIVE` · **Tipo:** `heartbeat`
**Última modificación:** 23 oct 2026

Esta adenda corrige y completa la Fase 0. En el diagnóstico anterior no había leído esta capa: es el **prompt operativo real del sistema que hoy corre en producción**, y es la fuente de requisitos más autorizada que existe, por encima del brief y por encima de las skills.

---

## 1. Qué es exactamente

```toml
version = 1
id = "monitoreo-seo-aeo-ie-mexico"
kind = "heartbeat"
name = "Monitoreo SEO/AEO IE multipaís"
status = "ACTIVE"
rrule = "DTSTART;TZID=America/Mexico_City:20261024T090000\nRRULE:FREQ=DAILY"
target_thread_id = "01a048ee-...e1edf434"
```

Un solo prompt de ~1.300 palabras que se ejecuta **a diario a las 09:00 de Ciudad de México** y que, en una única pasada, monitorea **seis países**. Sin estado persistente, sin base de datos, sin código: el "sistema" es el prompt más el conocimiento del modelo en ese hilo.

**Esto confirma el diagnóstico central:** no hay aplicación. Hay un prompt agendado.

---

## 2. Estructura del prompt

| Bloque | Contenido |
|---|---|
| Objetivo | Detectar pérdidas, oportunidades y temas nuevos; convertir solo las mejores en briefs. "Una noticia reciente no justifica por sí sola un artículo." |
| Separación obligatoria | "Ejecuta seis bloques independientes. No mezcles URLs, keywords, normativa, fuentes, moneda, terminología, ejemplos ni recomendaciones entre países." |
| 6 países | Blog + skills + MCP + fuentes oficiales + control de canibalización, por país |
| Proceso A–F | A) performance real · B) radar de coyuntura y demanda · C) puntuación /100 · D) intervenciones · E) contenido nuevo · F) AEO y diferenciación |
| Formato | 9 secciones de salida + backlog multipaís de **máximo 12 acciones** ordenado por impacto × urgencia ÷ esfuerzo |
| Semáforo | Verde / Amarillo / Rojo con criterios definidos |
| Seguridad | No publicar, no escribir Rank Math sin aprobación humana, no tocar schema/canonical/robots/redirects/slugs |

---

## 3. Los seis mercados con su configuración real

Esto es el **registro de mercados en su estado actual** — en prosa, dentro de un prompt. Es el insumo directo de `config/markets/*.yaml`.

| País | Blog | Skills actuales | MCP | Fuentes oficiales |
|---|---|---|---|---|
| México | `blog.alegra.com/mexico/` | ie-mex-editorial-agent, ie-estrategia-editorial, on-page-seo-auditor | `ie-mex` | SAT, DOF, gob.mx, Cámara de Diputados, SHCP, IMSS, INFONAVIT, PRODECON, INEGI, Banxico |
| España | **`blog.alegra.com/es/`** | ie-esp-editorial-agent, ie-estrategia-editorial, on-page-seo-auditor | `ie-esp` | AEAT, sede electrónica, BOE, Ministerio de Hacienda, Seguridad Social, gob.es, INE, Cámara de Comercio, INCIBE |
| Panamá | `blog.alegra.com/panama/` | ie-panama, ie-estrategia-editorial, on-page-seo-auditor | `ie-pan` | DGI, Gaceta Oficial, MEF, CSS, INEC, MICI, MITRADEL, AMPYME |
| Colombia | `blog.alegra.com/colombia/` | alegra-blog-ie, ie-estrategia-editorial, on-page-seo-auditor | `ie-col` | DIAN, Min. Hacienda, Min. Trabajo, UGPP, Supersociedades, SIC, DANE, BanRep, MinCIT, Min. Educación, Cámaras de Comercio |
| Costa Rica | `blog.alegra.com/costa-rica/` | alegra-blog-ie, ie-estrategia-editorial, on-page-seo-auditor | `ie-cri` | Min. Hacienda, Tributación, DGA, CCSS, MTSS, MEIC, BCCR, INEC, PROCOMER, Registro Nacional |
| Rep. Dominicana | `blog.alegra.com/republica-dominicana/` | alegra-blog-ie, ie-estrategia-editorial, on-page-seo-auditor | `ie-dom` | DGII, TSS, Min. Trabajo, MICM, Banco Central, ONE, ProDominicana |

Particularidades que el prompt fija por país y deben volverse configuración, no prosa:

- **Costa Rica:** "tono formal de usted" (sin excepción).
- **Panamá:** no confundir equipos fiscales con facturación electrónica SFEP.
- **Colombia y R. Dominicana:** enfoque empresario, no contador; RD con alertas específicas (ITBIS, ISR, e-CF, TSS, salario mínimo, doble sueldo, prestaciones).
- **España:** control de "contaminación normativa o semántica con otros países".
- **México, Colombia:** canibalización IE vs IE **y** IE vs "Siempre al Día" (el otro equipo editorial).

---

## 4. Correcciones a mi diagnóstico anterior

### ✅ Resuelto: P-5 — el dominio de España

**España es `https://blog.alegra.com/es/`.** Era mi pregunta bloqueante P-5 y ahora tiene respuesta verificada en la fuente de mayor autoridad disponible. Nótese que **ninguna skill lo decía**: `ie-estrategia-editorial` listaba solo 4 países y `alegra-blog-ie` no tenía la URL. Solo el prompt de producción la tenía.

Consecuencia: la ruta de España es `/es/`, no `/espana/`. El `basePath` del registro de mercados debe ser `es`.

### 🟡 Actualizado: C-1 — la NSM

Texto del prompt: *"La NSM es generación de leads orgánicos **y** sesiones con interacción."*

Ya no es que dos documentos digan cosas distintas: el que corre hoy **declara las dos como NSM**. Sigue siendo un problema de diseño (una métrica norte no puede ser dos, y a veces se mueven en direcciones opuestas), pero ahora sé que la operación real usa ambas. **C-1 baja de 🔴 a 🟡 y cambia de forma:** la pregunta ya no es "¿cuál?", sino "¿cuál es la primaria y cuál la de apoyo?".

### 🆕 Nuevo dato: los umbrales de decisión

El prompt define cortes que ni el brief ni las skills tenían:

| Puntuación | Decisión |
|---|---|
| **75–100** | Artículo + activo diferencial |
| **60–74** | Intervención o artículo estándar |
| **40–59** | Backlog o distribución |
| **< 40** | Descartar |

Esos cuatro cortes son regla de negocio y deben vivir en `core` como constantes configurables por mercado, no en el prompt.

### 🆕 Nuevo dato: el semáforo

- 🟢 **Verde:** estable o creciendo.
- 🟡 **Amarillo:** quick win, CTR bajo, frescura en riesgo, contenido commodity, activo o interlinks ausentes.
- 🔴 **Rojo:** caída sostenida, salida del top 10, canibalización fuerte, dato normativo obsoleto, pérdida material de visibilidad.

Cada color necesita una **definición numérica** para ser automatizable (¿qué es "CTR bajo"? ¿qué es "caída sostenida"?). Hoy son adjetivos. Ver §6.

### 🔴 Confirmado y agravado: C-2 — Ahrefs

El prompt operativo pide explícitamente: *"Prioriza GSC, GA4, Rank Math, **Ahrefs** y MCP."*

DataForSEO **no aparece en el sistema que corre hoy**, en ninguna forma. Entonces la contradicción no es "brief nuevo vs. skills viejas": es **brief nuevo vs. producción actual**. Si el MVP adopta DataForSEO, no está migrando documentación — está **cambiando la fuente de verdad de un sistema vivo**. Eso exige una decisión explícita tuya y un período de comparación, no un reemplazo silencioso.

También aparece **Rank Math** como fuente de performance, que el brief no contempla (solo WordPress como inventario).

### 🔴 Confirmado: C-6 — la seguridad es textual

El prompt dice "No publiques ni modifiques WordPress sin autorización" y "No escribas metadata de Rank Math sin aprobación humana". Es exactamente el punto de la arquitectura ADR-005: **una instrucción en un prompt no es una garantía técnica.** Hoy la única barrera entre el agente y el blog es que el modelo obedezca.

### 🟡 Persiste: C-7 — AEO sin fuente

El bloque F dice "Detecta preguntas donde motores de respuesta no citan a Alegra" pero **no define cómo se mide**. No hay conector, ni query, ni registro. Sigue bloqueante (P-7).

---

## 5. Problemas estructurales del prompt (que la app debe resolver)

| # | Problema | Por qué importa |
|---|---|---|
| E-1 | **Seis países en un solo contexto** | El prompt ordena "no mezcles" cinco veces. Esa repetición es la prueba de que el riesgo es real y estructural: un solo hilo, un solo contexto, seis mercados. El aislamiento por prompt es frágil; el aislamiento por `marketId` en la base es verificable. |
| E-2 | **Sin memoria entre corridas** | Un `heartbeat` diario no recuerda qué alertó ayer. No puede detectar "esto ya lo propuse y no se hizo", ni evitar repetir la misma recomendación 30 días seguidos. La app necesita `Opportunity` y `Decision` persistidas. |
| E-3 | **Sin baseline congelado** | Pide KPI "a 14/30/60 días" pero no guarda el punto de partida. Sin baseline, el seguimiento es una opinión. Ver ADR-011. |
| E-4 | **Umbrales en prosa** | "CTR bajo", "caída sostenida", "concentración del tráfico", "−5 posiciones" (este sí es numérico), "posición 4–15" (numérico). Mitad y mitad. |
| E-5 | **Costo y latencia de 6 países en una pasada** | Un solo turno debe hacer performance + radar + scoring + intervenciones + contenido nuevo de 6 mercados. En la práctica se prioriza lo que cabe, no lo que importa. |
| E-6 | **Sin trazabilidad** | No queda registro de qué dato sostuvo qué recomendación. El brief exige "evidencia" y el prompt no la persiste. |
| E-7 | **Dependencia de skills locales** | El prompt invoca `$ie-mex-editorial-agent`, etc. Si el equipo cambia de máquina, el sistema cambia de comportamiento. Eso es acoplamiento al escritorio, no un producto. |

---

## 6. Qué se puede convertir en código y qué no

| Parte del prompt | Destino | Automatizable |
|---|---|---|
| Los 6 blogs, rutas, MCP, fuentes oficiales | `config/markets/*.yaml` | ✅ total |
| Pesos 20/20/15/15/10/10/5/5 | `core/scoring/weights.ts` | ✅ total |
| Cortes 75/60/40 | `core/decision/thresholds.ts` | ✅ total |
| Comparación 28d vs 28d, YoY | `core/metrics/periods.ts` | ✅ total |
| "−5 posiciones", "posición 4–15" | `core/rules/` | ✅ total |
| Semáforo | `core/rules/semaforo.ts` | ⚠️ requiere definir umbrales numéricos |
| "No mezcles países" | `marketId` obligatorio + test T-3 | ✅ mejor que el prompt |
| Bloque B (radar de coyuntura) | Agente + fuentes oficiales | ⚠️ parcial: la novedad normativa requiere lectura e interpretación |
| Bloque D (intervenciones) | Agente (razonamiento `high`) | ⚠️ interpretación legitima del modelo |
| Bloque F (AEO) | Sin definir | ❌ bloqueado (P-7) |
| "No publiques sin autorización" | `MutationGuard` + test T-1/T-2 | ✅ deja de ser promesa |

---

## 7. Inventario actualizado de la documentación de origen

Para el paquete que se va a subir al repositorio, el orden de autoridad que propongo (y que conviene dejar escrito en `docs/` para que nadie lo reinterprete):

1. **`automation.toml`** — cómo funciona el sistema **hoy**, en producción. Máxima autoridad sobre mercados, fuentes y umbrales.
2. **Brief del proyecto** — cómo se quiere que funcione **mañana**. Máxima autoridad sobre stack, arquitectura, seguridad y alcance (READ_ONLY, multipaís configurable, DataForSEO).
3. **Skills** — documentos de requisitos editoriales. Autoridad sobre ICP, tono, categorías, funnel, sectores, contrato técnico SEO y contrato de mutación.

Donde 1 y 2 chocan → **decide una persona**, no el agente. Esos choques son C-1 (NSM), C-2 (Ahrefs/DataForSEO) y C-7 (AEO).

---

## 8. Lo que esta adenda NO cambia

- El repositorio sigue sin código: 0 archivos ejecutables.
- No hay base de datos, API, LiteLLM, Docker ni scheduler propios. Confirmado.
- Las 12 piezas de la Fase 1 (arquitectura, modelo de datos, contratos, ADRs) siguen vigentes y ahora están **mejor alimentadas**: el registro de mercados ya tiene sus 6 filas reales y la tabla de umbrales ya existe.
- Nada fue modificado: la automatización y las skills se leyeron en modo lectura.
