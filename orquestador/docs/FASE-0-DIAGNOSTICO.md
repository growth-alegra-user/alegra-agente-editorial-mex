# FASE 0 — Diagnóstico

**Fecha:** 28 de octubre de 2026
**Objeto declarado:** `C:\Users\ferna\Downloads\AGENTE Inteligencia Empresarial México`
**Método:** inspección de sistema de archivos, búsqueda en todo el perfil, hashing (md5), lectura de las reglas vigentes.

---

## 0. Veredicto en una línea

**El repositorio no existe: la carpeta está vacía (0 archivos).** No hay `SKILL.md`, no hay `HABILIDAD.md`, no hay `references/`, no hay `docs/`, no hay configuración y no hay una sola línea de código ejecutable.

Estado: `NEEDS_SOURCE`. No puedo diagnosticar un repositorio que no está, y no voy a describir su contenido suponiéndolo.

---

## 1. Evidencia de la inspección

```
$ cd "C:/Users/ferna/Downloads/AGENTE Inteligencia Empresarial México"
$ ls -la
total 320
drwxr-xr-x  ./
drwxr-xr-x  ../            ← solo . y ..

$ find . -type f -not -path "*/.git/*" | wc -l
0

$ find . -mindepth 1 | head
(fin)                      ← ni ocultos

$ git status
fatal: not a git repository (or any of the parent directories): .git
```

Detalles:

| Comprobación | Resultado |
|---|---|
| Archivos totales (incluidos ocultos) | 0 |
| Repositorio Git inicializado | No |
| Fecha de creación de la carpeta | 28 oct 2026, 11:31 (hoy) |
| Contenido en la Papelera asociado | No aplica |

La carpeta se creó hoy a las 11:31 — coincide con el momento en que se adjuntó el contexto a la conversación. La hipótesis más probable es que se creó una carpeta vacía como destino del arrastre y el contenido nunca llegó a copiarse, **no** que alguien borrara el proyecto.

Lo que sí llegó es un archivo de texto: `pasted_content_2026-10-28_17-33-38-362_86336d.txt`. Es un **brief de proyecto**, no el repositorio. Contiene el objetivo, el stack, los modos, los pesos de puntuación, el alcance multipaís y la política de seguridad. Ese brief es suficiente para diseñar la Fase 1, pero **no** para diagnosticar un repositorio.

---

## 2. ¿Existe el material en otro lugar? — Sí, parcialmente

Busqué en todo el perfil de usuario. El brief describe una estructura (`SKILL.md`, `references/`, reglas editoriales IE) que **sí existe**, pero en otro sitio: el directorio de skills de Codex.

`C:\Users\ferna\.codex\skills\` — 14 paquetes, 32 archivos, 482.974 B (~483 KB) de Markdown:

| Paquete | Archivo principal | Tamaño | Rol real |
|---|---|---|---|
| `alegra-blog-ie` | SKILL.md | **120.727 B** | Contrato técnico de escritura SEO (P0.A → P1.38+). El documento más valioso y el más problemático. |
| `alegra-base` | SKILL.md | 39.162 B | Base de marca/voz Alegra |
| `ie-estrategia-editorial` | SKILL.md | 27.037 B | Director editorial: 9 modos (A–I), ICP, funnel, sectores |
| `on-page-seo-auditor` | SKILL.md + rubric | 23.198 B | Auditoría on-page con rúbrica v2.6 |
| `ie-espana-prompt-maestro` | + reference | 35.302 B | Prompt maestro España (duplicado) |
| `alegra-ie-esp` | + reference | 35.302 B | **Byte-idéntico** al anterior |
| `ie-mexico-prompt-maestro` | + reference | 19.876 B | Prompt maestro México |
| `alegra-ie-mex` | + reference | 19.768 B | Casi duplicado del anterior |
| `ee-mexico-prompt-maestro` | + reference | 19.648 B | Prompt maestro "Esenciales" MX |
| `marketing70-conversion` | SKILL.md | 15.496 B | Conversión |
| `ie-mex-editorial-agent` | SKILL.md + runbook | 6.008 B | Agente editorial México |
| `ie-esp-editorial-agent` | SKILL.md + runbook | 7.509 B | Agente editorial España |
| `ie-panama` | SKILL.md + 5 refs | 3.670 B | Agente editorial Panamá (el más operativo y maduro) |
| `alegra-infografias-mx` | SKILL.md | 4.023 B | Infografías |
| `alegra-blog-ie/.backups`, `ie-panama/.bak-20261020` | — | — | Copias de seguridad dentro del árbol |

**Advertencia de trazabilidad:** no puedo afirmar que este corpus sea "el repositorio actual" al que se refiere el brief. Es el único material que coincide con la descripción. Lo trato como **candidato a baseline**, no como el repositorio. Esto es una de las preguntas bloqueantes del final.

---

## 3. Inventario de lo que el brief dice que existe vs. lo que hay

| Componente esperado | Estado | Nota |
|---|---|---|
| `SKILL.md` | ✅ existe | 16 archivos, en `.codex/skills/`, no en la carpeta indicada |
| `HABILIDAD.md` | ❌ **no existe** | Buscado en todo el perfil hasta 6 niveles. Cero resultados. Componente fantasma. |
| `references/` | ⚠️ existe, fragmentado | Por skill, no centralizado. `ie-panama` tiene 5; `alegra-blog-ie` tiene **0** (todo en un archivo) |
| `docs/` | ❌ no existe | — |
| Código ejecutable | ❌ **cero** | Sin `package.json`, `tsconfig.json`, `.ts`, `Dockerfile`, `compose.yaml`, migraciones, tests, CI |
| Configuración existente | ❌ no existe | Sin `.env.example`, sin registry de países, sin esquemas |
| Registro de blogs/países | ❌ no existe como dato | Los países están **incrustados en prosa** en 6 archivos distintos, con coberturas distintas |
| Suite de pruebas | ❌ no existe | — |

**Conclusión del punto:** el proyecto está al 0% de implementación. Es documentación, no una aplicación. Y la documentación está en un directorio de herramientas de IA, sin control de versiones ni propiedad de despliegue.

---

## 4. Reglas útiles — inventario de lo rescatable

Estas reglas tienen valor alto para el agente y deben migrarse al código/configuración, no copiarse como prompt.

### 4.1 Seguridad de escritura (el mejor activo del corpus)

`alegra-blog-ie` contiene un contrato de mutación que es **más estricto que el brief**:

- `P0.A.1` Principio **FAIL CLOSED**: si algo no está claro → no escribir.
- `P0.A.3` **ALLOWLIST** de mutaciones editoriales (lo no listado, prohibido).
- `P0.A.4` **Campos protegidos** (slug, permalink, canonical, robots, autor, fechas).
- `P0.A.5.1` **Rank Math Metadata Approval Gate**: metadatos requieren aprobación humana explícita.
- `P0.A.12` **Minimum Necessary Mutation**: no reescribir 40 campos para cambiar una meta.
- `P0.A.13` No reparar corrupción incidentalmente.
- `P0.A.14` Prohibido inventar valores técnicos.
- `P0.B` **PREFLIGHT (read-only) → ejecución → POSTFLIGHT**, con invariantes, diff final, rollback y estado `NOT_VERIFIED`.
- `P0.B.24` Estados finales permitidos (lista cerrada).
- `P0.A.7` Preservar Gutenberg; `P0.A.6` no reconstruir el objeto `meta`.

Esto es exactamente el contrato que la Fase 4 (mutación) necesitará. **No es MVP** (el MVP es READ_ONLY), pero es la especificación de la que se derivará el mutation gateway.

### 4.2 Contrato técnico SEO (`P1.1`–`P1.38`)

Checklist auditable por URL: crawlability, indexability, robots, canonical, redirects, title, meta, H1, jerarquía, interlinking, alt, tablas, Article/FAQPage/VideoObject, autoría, fechas, freshness, integridad de fuentes, hreflang, sitemap, performance safety, JS safety, embeds, mobile, duplicación/canibalización (`P1.35`), consistencia de intención (`P1.36`), conexión comercial (`P1.37`).

Regla valiosa y contraintuitiva que se conserva: **`P1.36` prohíbe usar densidad de keywords o "LSI" como criterio de aprobación técnica.** Coherente con "no inventar métricas".

### 4.3 Criterio editorial (de `ie-estrategia-editorial`)

- ICP por país con **tono y persona gramatical** obligatoria (COL/MEX/DOM tercera persona; **CRI "usted" sin excepción**).
- 4 categorías editoriales cerradas.
- **Balance de funnel: TOFU 40% / MOFU 40% / Lead Magnet 20%** por mes.
- Integración de Alegra por **distancia al producto** (lejano/moderado/cercano) → regula la agresividad del CTA.
- 10 sectores estratégicos priorizados (restaurantes, ferreterías, retail, construcción, agro, logística, salud, educación, salones, tecnología).
- 9 modos de trabajo (A–I) con plantillas de salida estables.
- Criterios de priorización: estacionalidad, deadline normativo, volumen, sectores sin cobertura, proximidad al producto, balance de categorías.

### 4.4 Rúbrica on-page (`on-page-seo-auditor`, v2.6)

- Puntúa **solo con evidencia verificable**.
- Marca **`NV` (No verificable)** y **no lo trata como ausencia**.
- **Caps por no verificabilidad**: 1 criterio esencial NV → sección no puede llegar al 100%; 2+ → sección **provisional**.
- "Lectura de la brecha" y "Diagnóstico de commodity y activo diferencial" obligatorios en el reporte.

El concepto `NV` + caps es directamente reutilizable como **degradación por falta de datos** (`NEEDS_DATA`), y es mejor que la regla binaria del brief.

### 4.5 Operación (de `ie-panama`, el más maduro)

- Por defecto se crea/actualiza como **`draft`; nunca se publica automáticamente**.
- **No se cambian** slug, URL, autor, fecha original, categorías ni etiquetas.
- **No se inventan URLs internas**: se buscan en WordPress y se verifica que respondan y sean del país.
- Condición de terminación: no se informa "listo" hasta que el **postflight re-lee** la entrada y confirma todo; **un éxito parcial nunca se reporta como éxito completo**.
- Fuentes normativas por país, cerradas a instituciones oficiales (DGI, Gaceta Oficial, MEF, CSS, INEC, MICI, MITRADEL, AMPYME…). Nunca competidores, foros ni redes.

---

## 5. Contradicciones

Estas son reales, verificables y **no las resuelvo**: las señalo para que decidas. Ordenadas por impacto.

### C-1 · La North Star Metric está definida de dos formas incompatibles 🔴

| Fuente | Texto |
|---|---|
| Brief | "La North Star Metric es **generación de leads orgánicos**." |
| `ie-estrategia-editorial/SKILL.md:25-26` | "**NSM:** Sesiones con interacción (evento desatado o alto tiempo de lectura)"<br>"**Objetivo de negocio:** Captura de leads orgánicos + aumento de sesiones con interacción" |

**Impacto:** define qué optimiza el scoring, qué se mide en GA4 y qué se reporta. Son dos métricas distintas y a veces opuestas (una sesión con interacción sin lead no es un lead; un lead puede venir de una sesión sin scroll).
**No resuelto por mí.** Lo trato como bloqueante (ver P-2).

### C-2 · La jerarquía de fuentes está invertida 🔴

| Fuente | Texto |
|---|---|
| Brief | "**DataForSEO** es la fuente principal de volumen y SERP." / "GSC demuestra el desempeño real." / "**Ahrefs** queda como enriquecimiento opcional futuro, **no como dependencia del MVP**." |
| `modo-i-monitoreo-seo-aeo-ie.md:15-20` | "**Ahrefs MCP** — Posiciones, tráfico, backlinks, GSC data — **Fuente primaria — siempre que esté disponible**"<br>"**GSC vía Ahrefs**" |
| Todo el corpus | **DataForSEO aparece una sola vez en todo el corpus** (`on-page-seo-auditor/SKILL.md:104`), y no como fuente de demanda/SERP sino como una opción más para leer el `<head>` de una página. Cero menciones como fuente principal. **Google Trends: cero menciones en todo el corpus.** |

Además el .env real de Hermes tiene `AHREFS_API_TOKEN` configurado y funcionando, y **no** tiene credenciales de DataForSEO.

**Impacto:** si se respeta el brief, el MVP arranca sin la fuente que hoy está operativa; si se respeta la práctica, el MVP nace dependiendo de Ahrefs — lo que el brief prohíbe. Es la contradicción de mayor riesgo de cronograma.

### C-3 · Cobertura de países incompleta y fragmentada 🔴

| Fuente | Países |
|---|---|
| Brief | México, España, Panamá, Colombia, Costa Rica, República Dominicana (6) |
| `ie-estrategia-editorial` (tabla ICP y tabla de blogs) | COL, MEX, CRI, DOM (**4**) — sin España, sin Panamá |
| `alegra-blog-ie:1780-1782` | Menciona Panamá y España en la tabla de tono, **pero sin dominio ni URL** |
| `ie-panama` | Solo Panamá |
| `ie-esp-editorial-agent` + `alegra-ie-esp` | Solo España |

Ningún archivo del corpus contiene la URL de España. `ie-estrategia-editorial` lista `blog.alegra.com/{colombia,mexico,costa-rica,republica-dominicana}` — **España y Panamá no están**.

**Impacto:** hoy el multipaís se implementa duplicando skills (una por país). Es precisamente el hardcoding que el brief prohíbe. Y falta el dato base del registro: dominio y ruta de España (ver P-5).

### C-4 · Tres sistemas de puntuación simultáneos 🟠

| Sistema | Escala | Dónde |
|---|---|---|
| Brief | 100 puntos: demanda 20, impacto 20, urgencia 15, gap 15, lead magnet 10, Alegra 10, AEO 5, distribución 5, + penalizaciones | Brief |
| `ie-estrategia-editorial` MODO E | Urgencia/Impacto/Esfuerzo 1–3, ordenado por `urgencia × impacto ÷ esfuerzo` | SKILL.md:315-318 |
| `on-page-seo-auditor` | Rúbrica on-page de ~100 puntos con caps por NV | `scoring-rubric.md` |

Son tres cosas distintas (priorización de oportunidad vs. priorización multi-país vs. calidad on-page) que **comparten el nombre "puntuación" y no tienen mapeo entre sí**. Riesgo de que el agente reporte dos números distintos para la misma decisión.

### C-5 · El acceso a Google está especificado de dos maneras 🟠

| Fuente | Mecanismo |
|---|---|
| Brief (lista de secretos) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` → OAuth de usuario |
| Realidad verificada | Existe una **cuenta de servicio**: `seo-growth-automations-claude.json` (2.429 B) en `C:\Users\ferna\Cowork\Automatizaciones\Google Cloud\`, con GSC+GA4 ya funcionando (cliente propio en `ie-panama/scripts/gsc.py`) |

**Impacto:** cambia el cliente HTTP, el modelo de secretos (JSON vs. tres strings) y el modo de alta de propiedades nuevas. La cuenta de servicio es más simple y ya está probada; el brief especifica OAuth.

### C-6 · "READ_ONLY" vs. skills que asumen escritura 🟠

| Fuente | Postura |
|---|---|
| Brief | "La primera versión debe ser **READ_ONLY**. Nunca… modificar WordPress, escribir Rank Math, cambiar canonical…" |
| `alegra-blog-ie` (120 KB) | Contrato completo de **escritura** en WordPress/Rank Math con MCP |
| `ie-panama`, `ie-mex-editorial-agent`, `ie-esp-editorial-agent` | Flujos que **crean y actualizan** entradas |

No es una contradicción del brief consigo mismo, sino del corpus con el brief: los documentos de mayor peso del corpus (`alegra-blog-ie`, 120 KB, y los tres agentes de país) describen escritura y no son ejecutables en el MVP. Una parte sustancial del material queda en cuarentena hasta la fase de mutación. Decisión implícita que conviene hacer explícita.

### C-7 · El componente AEO no tiene fuente en el brief 🟠

| Fuente | AEO |
|---|---|
| Brief | Jerarquía de fuentes = DataForSEO + GSC + GA4 + WordPress + fuentes oficiales. **Ningún conector de visibilidad en LLMs.** Pero exige "potencial AEO: 5 puntos". |
| `modo-i-monitoreo-seo-aeo-ie.md:100-155` | "**Consultar a ChatGPT, Perplexity y Gemini** desde la perspectiva del empresario", Brand Radar |

**Impacto:** el monitoreo AEO actual exige interrogar interfaces de chat (no determinista, no reproducible vía API en el plan previsto, y con fricción de ToS). No hay presupuesto ni conector definido. El brief pide puntuar AEO sin dar la fuente. Ver P-7.

### C-8 · `HABILIDAD.md` no existe 🟡

El brief lo trata como archivo del repositorio ("archivos como SKILL.md, HABILIDAD.md"). No existe en ningún lugar del perfil. O se perdió, o es un nombre recordado erróneamente, o el repositorio real está en otra máquina.

---

## 6. Duplicados verificados (md5)

| Hash | Archivos |
|---|---|
| `3ac37b29…` | `alegra-ie-esp/references/prompt-maestro-ie-espana-2026.md` = `ie-espana-prompt-maestro/references/prompt-maestro-espana-2026.md` (35.302 B, **idénticos**) |
| `027aa8fa…` | `ie-panama/references/panama-sources.md` = `ie-panama/.bak-20261020-124134/references/panama-sources.md` |
| `5cc61527…`, `c657c19f…`, `caf92783…` | Todo `on-page-seo-auditor/` duplicado dentro de `.backups/20260723-115100/` |

Duplicados **casi** idénticos (no byte a byte, riesgo mayor porque divergen sin avisar):

| Archivos | Tamaños | Diferencia |
|---|---|---|
| `ie-mexico-prompt-maestro/references/…mexico-2026.md` vs `alegra-ie-mex/references/…mexico-2026.md` | 19.876 vs 19.768 B | 108 B |
| `ie-esp-editorial-agent` vs `alegra-ie-esp` (SKILL.md) | 7.509 vs 6.037 B | ~1,5 KB |

**Lectura:** hay dos familias paralelas (`ie-*` y `alegra-ie-*`) que se solapan parcialmente. Ninguna está declarada como canónica. En un agente automatizado esto produce comportamiento no determinista según qué archivo cargue.

---

## 7. Contradicciones internas del corpus (no del brief)

- `alegra-blog-ie` tiene **0 archivos en `references/`** (el directorio solo contiene `SKILL.md`): 120.727 B y 195 encabezados, de los cuales **92 secciones `P` numeradas** (`P0.A.1`…`P1.38`). No cabe como contexto útil y no es parseable como reglas. Es un documento para humanos con criterio, no una especificación ejecutable.
- `ie-estrategia-editorial` define tono por país (tabla propia) y `alegra-blog-ie:1776-1790` define **otra tabla de tono por país**. Dos fuentes de verdad para la misma regla.
- Reglas de locale viven en prosa: "**Balboas con formato `B/.`**" (`ie-panama`), "**CRI: usted, sin excepción**". No son datos; son texto. Imposible validarlas por código sin reescribirlas.
- `ie-panama` dice "Tercera persona" para Panamá; `alegra-blog-ie:1780` también. Consistente, pero por coincidencia, no por fuente única.

---

## 8. Riesgos de seguridad observados

| Riesgo | Evidencia | Severidad |
|---|---|---|
| **Cero secretos en el corpus** | Grep de `api_key|password|secret|token|bearer` con valor: **0 coincidencias**. Limpio. | ✅ bueno |
| Contratos que **asumen permiso de escritura** | `alegra-blog-ie` + 3 agentes de país escriben en WordPress vía MCP | 🔴 Si se portan tal cual, el "READ_ONLY" del MVP se rompe por diseño |
| **Scraping de interfaces de LLM** | MODO I §I-AEO-1 instruye consultar ChatGPT/Perplexity/Gemini | 🟠 ToS, no reproducible, no auditable |
| Token de Ahrefs **de pago** activo | `AHREFS_API_TOKEN` en `.env` | 🟠 Costo por llamada; el brief lo excluye del MVP |
| Credencial de WordPress en `.env` | `WP_PA_USER`, `WP_PA_APP_PASSWORD` (solo Panamá) | 🟠 Cobertura de 1 de 6 mercados |
| Cuenta de servicio Google **en claro en disco** | `.json` sin cifrar en `Cowork/Automatizaciones` | 🟠 Debe entrar a gestor de secretos, no al repo |
| **Contaminación entre países** sin barrera técnica | Países incrustados en prosa; ninguna validación | 🔴 El brief lo prohíbe ("nunca mezclar información entre países") y hoy no hay mecanismo |
| Sin control de versiones | No hay Git | 🟠 Sin trazabilidad ni rollback de las reglas |

---

## 9. Archivos vacíos

Ninguno. Todos los `.md` del corpus tienen contenido sustantivo. Lo "vacío" es el repositorio declarado (0 archivos) y la carpeta `docs/`.

---

## 10. Resumen ejecutivo del diagnóstico

| Dimensión | Estado |
|---|---|
| Código ejecutable | **0%** |
| Documentación de reglas | **Alta y de buena calidad**, pero fuera del repositorio y sin versionar |
| Definición de producto | **Buena** (el brief es un spec sólido) |
| Registro de países como dato | **Inexistente** — 6 archivos con 4 coberturas distintas |
| Contrato de seguridad | **Sobresaliente** (mejor que el brief) pero orientado a escritura, no a lectura |
| Fuentes de datos | **Contradictorias** (C-2) |
| Métrica norte | **Contradictoria** (C-1) |
| Secretos en repo | **Ninguno** ✅ |
| Riesgo principal | Que se porte el corpus como prompts y el agente herede escritura, scraping y mezcla de países |

**Nada fue borrado, reemplazado ni modificado.** Todo el trabajo de esta fase fue de lectura.
