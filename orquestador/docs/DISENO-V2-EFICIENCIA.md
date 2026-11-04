# Diseño del agente editorial v2 — eficiencia y alcance

Documento de diseño. **No implementado, no desplegado.**

Motor único (Node/TypeScript) con trabajos separados. México, Panamá y Venezuela
son configuraciones, no agentes distintos.

---

## 0. Alcance y límites duros

| Programa | Rol | Escritura | Acción editorial |
|---|---|---|---|
| **IE** (blog.alegra.com) | `PRIMARY` | sí, con guardas | sí (optimizar, publicar) |
| **SAD** (siemprealdia.co) | **`REFERENCE_ONLY`** | **nunca** | **nunca** |

`programRole: REFERENCE_ONLY` para Siempre al Día es **inmutable** en el alcance de
HERMES:

```
writable: false
eligibleForEditorialAction: false
eligibleForPublication: false
eligibleForOptimization: false
eligibleForMerge: false
eligibleForRedirect: false
```

Automatizar SAD exigiría otro alcance, otra autorización, otra configuración y
otra revisión de seguridad. **No se habilita modificando HERMES.**

---

## 1. Accesos permitidos a SAD

- Google Search Console, solo lectura: consultas, páginas, clics, impresiones,
  CTR, posición.
- Títulos y snippets que devuelve GSC.
- HTTP `GET` a la página pública, **solo** cuando haga falta distinguir intención
  o ICP.

No se requieren credenciales de WordPress de SAD. No se accede a su panel, ni a
borradores, medios, metadatos privados ni endpoints autenticados.

## 2. Accesos prohibidos a SAD

Para `siemprealdia.co` y cualquier subdominio o API asociada: `POST`, `PUT`,
`PATCH`, `DELETE`, subida de archivos, creación o actualización de entradas,
Rank Math, categorías, etiquetas, medios, estado, slug, canonical, redirects,
schema y cualquier escritura autenticada.

La prohibición es independiente de que existan credenciales. **No se depende de
su ausencia como mecanismo de seguridad.**

## 3. Guardas técnicas (tres capas)

**A. Guard por programa.** Antes de cualquier mutación:
`assert(program.role !== 'REFERENCE_ONLY')`.

**B. Guard por host.** Denylist permanente para `siemprealdia.co` y sus
endpoints. El host de SAD **nunca** se añade a la allowlist de mutaciones.

**C. Guard por operación.** Solo se permite una mutación si el objetivo cumple
simultáneamente: programa `IE`, host autorizado, `market` activo, `postId`
existente en el inventario de IE, decisión que autoriza escritura y aprobación
presente cuando corresponde.

Las tres se ejecutan **inmediatamente antes de construir y enviar el request**,
no solo durante la planificación.

---

## 4. Conflictos IE contra SAD

- SAD es **evidencia comparativa**.
- IE es el **único objetivo posible de una acción**.
- No se modifica SAD, no se propone modificarlo, no se genera diff ni payload de
  escritura para SAD.

Toda salida separa:

```
referenceUrls []   // solo SAD
actionableUrls []  // solo IE
```

Validación obligatoria:

```
actionableUrls.every(u => u.host === 'blog.alegra.com' && u.market === marketActivo)
```

Si alguna URL de SAD aparece en `actionableUrls`, **el job falla antes de
generar contenido o publicar**.

### Decisiones permitidas en conflictos entre portales

`VALID_OVERLAP` · `DIFFERENTIATE_IE` · `REFOCUS_IE` · `NO_TOCAR_IE` ·
`NEEDS_DATA` · `NEEDS_HUMAN_REVIEW`

**`MERGE_PROPOSAL` no se usa entre IE y SAD.** Solo entre dos URL de IE del mismo
mercado, y aun así produce únicamente un documento, nunca una mutación.

`DIFFERENTIATE_ICP`, cuando existe SAD, significa: *modificar el enfoque de la URL
de IE para empresarios, conservando SAD intacto como referencia*. Nunca ambas.

---

## 5. Clasificación del ICP (sin inventar)

Orden de evidencia, se detiene en cuanto resuelve:

1. consulta
2. título
3. snippet
4. H1 público
5. fragmento público mínimo

No se descarga el artículo completo si lo anterior basta. Intenciones
distinguidas: **empresarial · técnico-contable · laboral personal · normativa ·
mixta · ambigua**. Una sección —derecho laboral, herramientas, trámites— no
determina por sí sola el ICP.

Sin evidencia suficiente: `NEEDS_DATA` o `NEEDS_HUMAN_REVIEW`.

## 6. Inventario de SAD

La falta de WordPress de SAD **no bloquea** el análisis: se usa GSC de SAD,
títulos y snippets, datos públicos de la URL y SERP cuando esté disponible.
`NEEDS_DATA` solo si con eso no se puede determinar la relación de intención.
Nunca se piden credenciales administrativas de SAD.

---

## 7. Arquitectura E1–E6

```
E1  Datos            código  inventario IE (24 h) · GSC IE (24 h) · GSC SAD (24 h)
                             Ahrefs volumen (30 d) · SERP (24 h)        → 0 tokens
E2  Canibalización   código  agrupa, cruza IE/SAD, aplica umbrales       → 0 tokens
                     modelo  solo casos ambiguos: ≤5 casos, ≤3 URLs     ≤3.000
E3  Decisión         código  11 decisiones + las 6 de IE/SAD             → 0 tokens
E4  Brief            modelo  solo si la decisión genera contenido        ≤4.500
E5  Artículo         modelo  una sola generación                        ≤10.000
E6  Validación       código  variantes + errores materiales              → 0 tokens
    Reparación       código  triviales en código; 1 campo con modelo     ≤1.500
    Publicación      código  slug invariante, respaldo previo, guardas    → 0 tokens
```

## 8. Decisiones (E3)

`OPTIMIZAR` · `PUBLICAR` · `MERGE_PROPOSAL` · `DIFFERENTIATE_ICP` ·
`DIFFERENTIATE_SECTOR` · `LOCALIZE` · `NO_TOCAR` · `NEEDS_DATA` ·
`NEEDS_HUMAN_REVIEW` · `DEFERRED_BY_BUDGET`
más, en conflictos de portal: `DIFFERENTIATE_IE` · `REFOCUS_IE` · `NO_TOCAR_IE` ·
`VALID_OVERLAP`.

`MERGE_PROPOSAL` no autoriza fusionar, borrar, redirigir ni cambiar canonical,
slug o estado.

## 9. Umbrales de canibalización

Impresiones de la consulta ≥500 · ≥2 URLs del mismo dominio · cada URL con ≥10 %
de los clics · diferencia de posición entre las dos primeras ≤10 · alternancia
entre ventanas de 28 días. Consultas por debajo de 500 no se analizan.

Estados: `VALID_OVERLAP`, `POSSIBLE_CANNIBALIZATION`, `CONFIRMED_CANNIBALIZATION`,
`ICP_CONFLICT`, `GEO_CONTAMINATION`, `NEEDS_DATA`.

La similitud de términos **no confirma** por sí sola: confirman los clics
repartidos y la alternancia.

## 10. AEO

Módulos: `src/aeo/questions.ts`, `adapters/`, `evaluate.ts`, `cache.ts`,
`history.ts`. Estados: `CITED`, `NOT_CITED`, `COMPETITOR_CITED`,
`WRONG_COUNTRY`, `INCOMPLETE_ANSWER`, `INCORRECT_ANSWER`, `UNAVAILABLE`,
`NEEDS_HUMAN_REVIEW`.

Sin motor conectado el resultado es **`UNAVAILABLE`**: no se simula ni se gasta un
token. Contabilidad separada en tres columnas: consultas externas, tokens de
evaluación, costo por proveedor.

## 11. Validador de keywords

Por campo: `PASS` · `PASS_WITH_VARIANT` · `WARNING` · `FAIL`. Acepta
singular/plural, sinónimos, cambio de orden, variante local, entidad equivalente y
formulación conversacional.

Bloquean solo errores materiales: intención, país o ICP incorrectos; H1 de otro
tema; promesa falsa; stuffing severo; contenido incompleto; evidencia obligatoria
ausente.

## 12. Fallo sin reescritura completa

Una sola generación. Si falla la validación: no se publica, se clasifican los
errores, se reparan **determinísticamente** los triviales, se permite **1 llamada
de ≤1.500 tokens a un solo campo**, y si el error es editorial se marca
`NEEDS_REVISION` conservando el borrador. El consumo se registra igual.

## 13. Modelo de datos

```
data/fichas/<programa>/<mercado>/<slug>.json
  IE:  url, postId, market, role, title, h1, slug, categoria, fecha,
       keywordPrincipal, intent, resumen(≤150), hashContenido, embeddingRef,
       metricas, ultimoAnalisis
  SAD: url, programa:SAD, role:REFERENCE_ONLY, market, query, title, snippet,
       publicH1?, intent, metricasGSC, fechaConsulta, source, writable:false

data/canibalizacion/<mercado>/<fecha>.json
  consulta, referenceUrls[], actionableUrls[], estado, confianza,
  evidencia{clicsRepartidos,alternancia,posiciones}, decision, requiereHumano

data/aeo/<mercado>/<fecha>.json
  pregunta, motor, estado, urlCitada, competidor, pais, tokensEvaluacion, costoProveedor

data/observabilidad/<fecha>.jsonl
  mercado, job, modulo, modelo, tokens{entrada,salida,razonamiento}, cacheHit,
  motivo, casos, programa

data/auditoria/sad-<fecha>.jsonl
  lectura: fuente, operacion, mercado, consulta, url, finalidad, fecha
  escritura: WRITE_BLOCKED, host, metodo, moduloOrigen, fecha, motivo
```

**Nunca se guardan payloads de escritura para SAD.**

## 14. Presupuestos

| Trabajo | Llamadas | Salida máx. |
|---|---|---|
| Optimizar | 2 | 14.000 |
| Publicar | 2 | 14.000 |
| Conflictos | 1 | 3.000 |
| Reparación | 1 | 1.500 |
| AEO evaluación | 3-5 / día | 2.000 |
| Día completo | — | 60.000 |

Al agotarse: se detienen las llamadas, se conservan resultados parciales y los
pendientes quedan `DEFERRED_BY_BUDGET`.

## 15. Pruebas obligatorias (offline, con fixtures)

**Alcance SAD**
1. una URL de SAD puede aparecer en `referenceUrls`
2. una URL de SAD **nunca** aparece en `actionableUrls`
3. `POST` a siemprealdia.co falla
4. `PUT` falla
5. `PATCH` falla
6. `DELETE` falla
7. credenciales presentes no habilitan escritura
8. `DIFFERENTIATE_IE` solo genera cambios para IE
9. `MERGE_PROPOSAL` entre IE y SAD se rechaza
10. `MERGE_PROPOSAL` entre dos URL de IE produce solo un documento
11. el análisis funciona con GSC y datos públicos, sin WordPress de SAD
12. clasificación ambigua → `NEEDS_DATA` o `NEEDS_HUMAN_REVIEW`
13. el job falla si una URL de SAD llega a publicación
14. ningún adaptador de WordPress de SAD se registra al iniciar

**Eficiencia**
15. consulta con una sola URL → 0 llamadas al modelo
16. artículo sin cambios (mismo hash) reutiliza resumen, intención y embedding
17. dos intenciones distintas se resuelven sin modelo
18. solo los conflictos ambiguos llaman al modelo
19. el job de México no carga inventarios de Panamá ni Venezuela
20. contaminación geográfica recupera solo las URLs implicadas
21. AEO respeta TTL y límites
22. la validación usa fragmentos antes que el artículo completo
23. el presupuesto detiene llamadas adicionales
24. se conservan resultados parciales
25. no se genera artículo antes de resolver canibalización
26. el informe registra tokens y costo por módulo

**Validador**
27. keyword exacta ausente con variante válida → `PASS_WITH_VARIANT`
28. title y H1 distintos pero coherentes → pasa
29. repetición artificial → falla por stuffing
30. intención incorrecta → falla
31. variante local correcta → pasa

## 16. Consumo esperado

| | Antes | Después |
|---|---|---|
| Día típico | 36.000-75.000 | **12.000-18.000** |
| Publicaciones | 3 al día | solo con hueco real (puede ser 0) |
| Reintentos de artículo | frecuentes | ninguno |

Criterio de aceptación: ≥80 % del filtrado sin modelo, −70 % de URLs enviadas y
**0 llamadas** en las pruebas 15, 17 y 19.
