# FASE 1 — Arquitectura propuesta

**Proyecto:** Agente Editorial SEO/AEO multipaís — Inteligencia Empresarial (Alegra)
**Versión:** 0.1 (para aprobación)
**Estado:** diseño. Nada implementado, nada desplegado.

> **Premisa de esta fase:** el diagnóstico (Fase 0) concluyó que el repositorio declarado está vacío. Esta arquitectura se deriva del **brief adjunto** — que sí es un spec suficiente — y de las **reglas del corpus `ie-*`** que rescaté como baseline. Donde el corpus y el brief chocan, señalo la decisión propuesta y la marco como *pendiente de tu aprobación*; no la doy por resuelta.

---

## 1. Diagrama de arquitectura

```
                            ┌──────────────────────────────────────────────┐
                            │           COOLIFY (un stack)                 │
                            │                                              │
  GitHub ──push──▶ build ──▶│  ┌────────────┐   ┌──────────────────────┐    │
                            │  │editorial-  │   │  editorial-worker    │    │
                            │  │api (Fastify)│  │  (BullMQ consumers)  │    │
                            │  └─────┬──────┘   └──────────┬───────────┘    │
                            │        │                     │                │
                            │  ┌─────┴─────────────────────┴───────────┐    │
                            │  │   @editorial/core  (determinista)     │    │
                            │  │   scoring · validación · diff · reglas│    │
                            │  └─────┬─────────────────────┬───────────┘    │
                            │        │                     │                │
                            │  ┌─────▼──────┐        ┌─────▼──────┐         │
                            │  │ scheduler  │        │ @editorial │         │
                            │  │ (cron BullQ)│        │ /connectors│         │
                            │  └─────┬──────┘        └─────┬──────┘         │
                            │        │                     │                │
                            │  ┌─────▼──────┐   ┌──────────▼──────┐  ┌─────┐│
                            │  │  postgres  │   │     litellm     │  │redis││
                            │  │  (Prisma)  │   │  alias editorial│  │     ││
                            │  └────────────┘   └────────┬────────┘  └─────┘│
                            └─────────────┬──────────────┼─────────────────┘
                                          │              │
              ┌───────────────────────────┴──┐    ┌──────▼───────────────┐
              │  APIs externas (READ_ONLY)   │    │  Modelo (via LiteLLM)│
              │                              │    │  gpt-6.1-sol         │
              │  DataForSEO  ─ volumen, SERP │    │  Responses API       │
              │  Google Search Console ─ clics│    │  reasoning: medium   │
              │  GA4 ─ sesiones, leads        │    └──────────────────────┘
              │  WordPress REST ─ inventario   │
              │  Fuentes oficiales ─ exactitud │    ┌──────────────────────┐
              └──────────────────────────────┘    │  Google Chat         │
                                                  │  (notificación +     │
                                                  │   enlace aprobación) │
                                                  └──────────────────────┘
```

**Lectura del diagrama:** hay un solo lugar donde se llama al modelo (worker → LiteLLM). Hay un solo lugar donde se calculan números (core determinista). Hay un solo lugar donde se habla con el exterior (conectores). El API no llama al modelo.

---

## 2. Límites: qué pertenece a quién

Esta tabla es el contrato de responsabilidad. Si una pieza hace algo que no está en su columna, es un bug de arquitectura.

| Capa | Es responsable de | Tiene prohibido |
|---|---|---|
| **Conectores** (`packages/connectors`) | Autenticar, paginar, reintentar con backoff, normalizar a tipos internos, registrar `source`/`capturedAt`/`marketId`, emitir `DataGap` ante fallo | Calcular métricas derivadas, decidir, llamar al modelo, **cualquier método HTTP distinto de GET** |
| **Núcleo determinista** (`packages/core`) | Sumar, calcular CTR, comparar periodos, detectar pérdidas, puntuar, validar campos, clasificar URLs por mercado, detectar duplicados, ordenar, generar el packet de decisión | Llamar a red, llamar al modelo, leer reloj del sistema sin inyectarlo (todo `now` es parámetro) |
| **Agente** (`packages/agent`) | Orquestar modos, construir contexto, decidir *cuándo* hace falta el modelo, validar la salida del modelo contra evidencia, degradar a `NEEDS_DATA` | Inventar números, calcular (delega al core), escribir en sistemas externos |
| **LiteLLM** | Enrutar al modelo real, reintentos, timeouts, límites de gasto, logging de uso | Contener lógica editorial, decidir, persistir dominio |
| **Modelo** | Interpretar intención, explicar causas, evaluar temporalidad, detectar commodity, redactar briefs y borradores, sintetizar | Ser fuente de una métrica, tener autoridad final sobre una decisión, ver datos de otro mercado que no le toca |
| **Almacenamiento (Postgres)** | Verdad única del dominio, evidencia con procedencia, auditoría inmutable | Guardar secretos, guardar métricas sin fuente |
| **Redis / BullMQ** | Colas, locks, caché efímero, idempotencia | Ser fuente de verdad de nada |
| **Scheduler** | Disparar jobs por mercado en su zona horaria | Contener lógica de negocio |
| **Coolify** | Construir, correr, reiniciar, healthchecks, secretos de entorno | Ser invocado por el agente en runtime |

### Frontera crítica: el `MutationGuard`

Aunque el MVP es READ_ONLY, la garantía no puede ser "el prompt dice que no escriba". Se implementa así:

- Un único cliente HTTP compartido por todos los conectores.
- Allowlist de métodos: `GET` y `HEAD`. Cualquier otro verbo lanza `MutationBlockedError` **antes** de salir a la red, y se registra en `audit_log` con severidad `critical`.
- La allowlist es una constante compilada, no una variable de entorno.
- Test dedicado que falla el build si algún conector intenta otro verbo (ver §8, T-7).

Resultado: "READ_ONLY" deja de ser una promesa y pasa a ser una propiedad verificable del binario.

---

## 3. Estructura propuesta del repositorio

Monorepo, pnpm workspaces, TypeScript strict, un solo lenguaje.

```
editorial-agent/
├── apps/
│   ├── api/                      # Fastify: REST read-only + endpoints de aprobación
│   │   ├── src/routes/{health,markets,opportunities,decisions,approvals,runs}.ts
│   │   └── Dockerfile
│   ├── worker/                   # consumidores BullMQ
│   │   ├── src/jobs/{ingest,detect,score,interpret,decide,brief,report,followup}.ts
│   │   └── Dockerfile
│   └── scheduler/                # dispara jobs por mercado/tz
│       ├── src/cron.ts
│       └── Dockerfile
├── packages/
│   ├── core/                     # ⬅ cero red, cero LLM, 100% testeable
│   │   ├── src/metrics/{ctr,periods,positions,aggregate}.ts
│   │   ├── src/scoring/{weights,penalties,compose}.ts
│   │   ├── src/rules/{cannibalization,thin-traction,url-market,duplicates}.ts
│   │   ├── src/decision/{states,packet,review-date}.ts
│   │   └── src/validation/{schemas,degradation}.ts
│   ├── connectors/
│   │   ├── src/http/guard.ts     # MutationGuard
│   │   ├── src/{dataforseo,gsc,ga4,wordpress,official-sources}/
│   │   └── src/__fixtures__/     # respuestas grabadas, sin llamadas reales
│   ├── agent/
│   │   ├── src/modes/{monitor,research,audit,opportunity,intervention,brief,draft,followup,multicountry}.ts
│   │   ├── src/llm/{client,evidence-contract,validators}.ts
│   │   └── src/prompts/          # versionados, con hash
│   ├── db/                       # Prisma schema + migraciones + repos
│   ├── config/                   # registro de mercados (YAML) + loader Zod
│   └── shared/                   # tipos, errores, logger (Pino), utilidades
├── config/
│   └── markets/
│       ├── _schema.ts            # Zod: forma obligatoria de todo mercado
│       ├── mx.yaml
│       ├── es.yaml
│       ├── pa.yaml
│       ├── co.yaml
│       ├── cr.yaml
│       └── do.yaml
├── docs/
│   ├── adr/                      # decisiones (este documento es ADR-000)
│   ├── contracts/                # contratos de integración
│   └── runbooks/
├── docker/
│   ├── compose.yaml
│   └── litellm/config.yaml       # model_list, alias editorial-core
├── prisma/
│   └── schema.prisma
└── .github/workflows/ci.yaml      # lint · typecheck · test · build · docker · secret-scan
```

**Regla estructural:** `packages/core` **no puede** importar `connectors`, `agent`, `db`, ni `openai`. Se fuerza con una regla de lint de dependencias (`import/no-restricted-paths`). Si el core no puede tocar la red, el determinismo es comprobable.

---

## 4. Modelo de datos inicial

### 4.1 Principios

1. **Ninguna métrica existe sin procedencia.** Toda fila de métrica lleva `source`, `marketId`, `locale`, `windowStart`, `windowEnd`, `capturedAt`, `method`.
2. **`marketId` es obligatorio en toda tabla de dominio.** No hay tablas globales de contenido.
3. **La evidencia es inmutable.** `evidence` es append-only; las decisiones la referencian por id, no la copian.
4. **Los huecos de datos son datos de primera clase.** `data_gaps` es una tabla, no un `null`.
5. **Configuración versionada.** `market_config_versions` guarda cada cambio del YAML con hash, para poder responder "¿con qué reglas se tomó esta decisión?".

### 4.2 Esquema (Prisma, extracto sustantivo)

```prisma
// ─── Registro de mercados (configurable, sin hardcode) ───────────────
model Market {
  id            String   @id            // "mx", "es", "pa", "co", "cr", "do"
  countryCode   String                  // ISO 3166-1 alpha-2
  active        Boolean  @default(true)

  domain        String                  // "blog.alegra.com"
  basePath      String                  // "/mexico" | "/espana" | "" ...
  locale        String                  // "es-MX"
  languageCode  String                  // "es" — para DataForSEO
  locationCode  Int                     // 2484 = México — DataForSEO
  currency      String                  // "MXN"
  timezone      String                  // "America/Mexico_City"

  icp           Json                    // arquetipos + dolor principal
  tone          Json                    // registro + persona gramatical
  officialSources Json                  // lista cerrada de instituciones
  gscProperty   String                  // "sc-domain:alegra.com" | URL prefix
  ga4PropertyId String
  wpSiteKey     String                  // referencia a secreto, no al valor
  competitors   Json
  alegraProducts Json
  leadMagnets   Json
  clusters      Json
  cannibalizationRules Json

  createdAt     DateTime @default(now())
  versions      MarketConfigVersion[]
  articles      Article[]
  metrics       MetricObservation[]
  @@index([countryCode])
}

model MarketConfigVersion {
  id         String   @id @default(cuid())
  marketId   String
  hash       String                    // sha256 del YAML aplicado
  config     Json
  appliedAt  DateTime @default(now())
  market     Market   @relation(fields: [marketId], references: [id])
}

// ─── Inventario editorial (WordPress, solo lectura) ──────────────────
model Article {
  id            String   @id @default(cuid())
  marketId      String
  wpId          Int
  url           String
  slug          String
  title         String
  status        String                  // publish | draft | ...
  publishedAt   DateTime?
  modifiedAt    DateTime?
  categories    String[]
  clusterKey    String?
  wordCount     Int?
  contentHash   String                  // para detectar cambios silenciosos
  gutenbergOk   Boolean?

  market        Market   @relation(fields: [marketId], references: [id])
  metrics       MetricObservation[]
  @@unique([marketId, wpId])
  @@index([marketId, clusterKey])
}

// ─── Métricas con procedencia obligatoria ────────────────────────────
enum MetricSource { DATAFORSEO GSC GA4 WORDPRESS OFFICIAL }
enum Granularity   { QUERY PAGE PAGE_QUERY MARKET_DAY }

model MetricObservation {
  id           String   @id @default(cuid())
  marketId     String
  articleId    String?
  source       MetricSource
  granularity  Granularity

  query        String?
  pageUrl      String?
  windowStart  DateTime
  windowEnd    DateTime
  capturedAt   DateTime @default(now())
  locale       String
  method       String                   // "gsc.searchanalytics.query" | "dfs.serp.google.organic.live"

  clicks       Int?
  impressions  Int?
  ctr          Float?
  position     Float?
  volume       Int?                     // DataForSEO monthly searches
  difficulty   Float?

  sessions          Int?
  engagedSessions   Int?
  leads             Int?
  conversions       Int?

  raw          Json?                    // payload original para auditoría
  market       Market   @relation(fields: [marketId], references: [id])
  article      Article? @relation(fields: [articleId], references: [id])
  @@index([marketId, source, windowStart])
  @@index([marketId, query])
}

// ─── Evidencia citada por el modelo (append-only) ────────────────────
model Evidence {
  id          String   @id @default(cuid())
  marketId    String
  kind        String   // metric | serp | inventory | official_source | llm_output
  refId       String   // id de MetricObservation / SerpSnapshot / Article
  summary     String
  payloadHash String
  createdAt   DateTime @default(now())
  citedBy     DecisionEvidence[]
}

// ─── SERP congelada ──────────────────────────────────────────────────
model SerpSnapshot {
  id         String   @id @default(cuid())
  marketId   String
  query      String
  capturedAt DateTime @default(now())
  engine     String   @default("google")
  results    Json     // [{position, url, domain, title, isAlegra}]
  paa        Json?    // People Also Ask
  features   Json?    // snippet, video, local...
}

// ─── Oportunidad detectada (determinista) ────────────────────────────
model Opportunity {
  id          String   @id @default(cuid())
  marketId    String
  kind        String   // CTR_COLLAPSE | POSITION_DROP | QUICK_WIN | CANNIBALIZATION | THIN_TRACTION | GAP | UPDATE_STALE
  articleId   String?
  query       String?
  detectedAt  DateTime @default(now())
  detector    String   // función determinista que lo produjo
  score       Float    // calculado por core, nunca por el modelo
  scoreParts  Json     // desglose por criterio
  evidenceIds String[]

  decision    Decision?
  @@index([marketId, kind, detectedAt])
}

// ─── Decisión editorial ──────────────────────────────────────────────
enum DecisionType {
  CREATE INTERVENE MAINTAIN DISTRIBUTE DISCARD NEEDS_DATA TECHNICAL_REPAIR
}
enum DecisionState {
  PROPOSED AWAITING_APPROVAL APPROVED REJECTED EXPIRED SUPERSEDED
}

model Decision {
  id             String   @id @default(cuid())
  marketId       String
  opportunityId  String?  @unique
  type           DecisionType
  state          DecisionState @default(PROPOSED)

  score          Float
  confidence     Float
  reasons        Json     // [{claim, evidenceIds[]}]
  missingData    Json     // campos que impiden decidir
  risks          Json
  kpi            Json     // [{metric, baseline, target}]
  reviewDate     DateTime

  modelAlias     String?  // "editorial-core"
  modelVersion   String?
  promptHash     String?
  reasoningLevel String?  // low|medium|high|xhigh
  tokensIn       Int?
  tokensOut      Int?

  createdAt      DateTime @default(now())
  reviewedAt     DateTime?
  reviewer       String?

  evidence       DecisionEvidence[]
  approval       ApprovalRequest?
  intervention   Intervention?
  @@index([marketId, state])
}

model DecisionEvidence {
  decisionId String
  evidenceId String
  @@id([decisionId, evidenceId])
}

// ─── Brief / borrador ────────────────────────────────────────────────
model Brief {
  id           String   @id @default(cuid())
  marketId     String
  decisionId   String
  primaryQuery String
  intent       String
  outline      Json
  aeoQuestions Json
  sources      Json
  interlinks   Json
  leadMagnet   Json?
  createdAt    DateTime @default(now())
}

// ─── Seguimiento 14 / 30 / 60 ────────────────────────────────────────
model FollowUpCheckpoint {
  id            String   @id @default(cuid())
  marketId      String
  subjectType   String   // decision | article
  subjectId     String
  dueAt         DateTime
  horizonDays   Int      // 14 | 30 | 60
  baseline      Json
  measured      Json?
  verdict       String?  // WORKING | FLAT | REGRESSED | NEEDS_DATA
  completedAt   DateTime?
  @@index([dueAt, completedAt])
}

// ─── Huecos de datos (primera clase) ─────────────────────────────────
model DataGap {
  id        String   @id @default(cuid())
  marketId  String
  source    MetricSource
  scope     String   // "ga4.leads" | "dfs.volume" | "gsc.property"
  reason    String   // MISSING_CREDENTIAL | API_ERROR | EMPTY_RESULT | RATE_LIMITED
  detail    Json?
  blocked   String[] // decisiones que este hueco bloquea
  createdAt DateTime @default(now())
  resolvedAt DateTime?
}

// ─── Auditoría inmutable ─────────────────────────────────────────────
model AuditLog {
  id         String   @id @default(cuid())
  at         DateTime @default(now())
  actor      String   // "worker" | "scheduler" | "user:<id>" | "system"
  action     String
  marketId   String?
  entity     String?
  entityId   String?
  severity   String   // info | warn | critical
  payload    Json
  @@index([at])
}

// ─── Ejecución (trazabilidad de una corrida) ─────────────────────────
model RunLog {
  id         String   @id @default(cuid())
  marketId   String?
  mode       String
  startedAt  DateTime @default(now())
  finishedAt DateTime?
  status     String   // RUNNING | OK | PARTIAL | FAILED
  steps      Json     // [{name, status, ms, gaps}]
  gaps       Int      @default(0)
}
```

### 4.3 Invariantes verificables por test

| # | Invariante | Cómo se prueba |
|---|---|---|
| I-1 | Toda `MetricObservation` tiene `source`, `marketId`, `locale`, `windowStart`, `windowEnd`, `capturedAt`, `method` | Zod + constraint NOT NULL |
| I-2 | Ninguna consulta devuelve filas de otro mercado | Test de aislamiento con datos sembrados en 6 mercados |
| I-3 | Toda `Decision` con `state != NEEDS_DATA` cita al menos 1 `Evidence` | Constraint + test |
| I-4 | `Decision.score` proviene de `core`, con `scoreParts` completo | Comparar contra recálculo independiente |
| I-5 | Ninguna decisión existe sin `reviewDate` | NOT NULL |
| I-6 | `AuditLog` no admite UPDATE ni DELETE | Permiso de BD revocado + test |

---

## 5. Contratos de las integraciones

Todos los conectores implementan la misma forma. El fallo **no** es una excepción que tumba la corrida: es un `DataGap`.

```ts
type Source = 'DATAFORSEO' | 'GSC' | 'GA4' | 'WORDPRESS' | 'OFFICIAL';

interface FetchResult<T> {
  ok: boolean;
  data: T | null;
  gap: DataGap | null;      // si ok=false, esto es obligatorio
  source: Source;
  marketId: string;
  capturedAt: string;        // ISO 8601 UTC
  provenance: { endpoint: string; method: 'GET' | 'HEAD'; paramsHash: string };
}

interface Connector<TQuery, TData> {
  readonly source: Source;
  fetch(q: TQuery, ctx: { marketId: string; now: Date; signal: AbortSignal }): Promise<FetchResult<TData>>;
}
```

### 5.1 DataForSEO (fuente primaria de demanda y SERP)

| Aspecto | Definición |
|---|---|
| Auth | HTTP Basic: `DATAFORSEO_LOGIN` / `DATAFORSEO_PASSWORD` |
| Operaciones MVP | `google_ads.search_volume`, `serp_google_organic_live_advanced`, `dataforseo_labs.keyword_ideas`, `related_keywords`, `suggestions`, `ranked_keywords`, `bulk_keyword_difficulty`, `on_page.instant_pages` |
| Parámetros por mercado | `location_code` y `language_code` **vienen de `Market`**, nunca del código |
| Trends | Solo `relative popularity` + temporalidad. **Nunca** se mapea a `volume` (regla del brief) |
| Dificultad | `keyword_difficulty` de DataForSEO ≠ competencia de Google Ads. Son campos distintos y así se persisten |
| Costo | Cada llamada cuesta. Presupuesto por corrida declarado en config; al excederlo → `DataGap(RATE_LIMITED)` y corrida `PARTIAL` |
| Fallo | `ok:false` → `DataGap` → las decisiones dependientes pasan a `NEEDS_DATA` o `confidence ≤ 0.3` |

### 5.2 Google Search Console (evidencia propia)

| Aspecto | Definición |
|---|---|
| Auth | **Cuenta de servicio** (recomendado; ver ADR-008 y contradicción C-5) |
| Propiedad | `Market.gscProperty` — `sc-domain:` o prefijo URL |
| Datos | clicks, impressions, ctr, position, por query y por page |
| Ventanas | 28d actual vs 28d anterior (alineadas, mismas longitudes) |
| Latencia conocida | 2–3 días de retraso; el rango se calcula desde `now - 3d`, no desde `now` → campo `dataFreshnessDays` |
| Fallo | Sin acceso a la propiedad → `DataGap(MISSING_CREDENTIAL)` con `scope: "gsc.<market>"` |

### 5.3 GA4 (métricas de negocio y North Star)

| Aspecto | Definición |
|---|---|
| Auth | Misma cuenta de servicio |
| Datos | sessions, engagedSessions, conversions, eventos de lead por landing page |
| **Pendiente** | **Nombres exactos de los eventos de lead por mercado** — ver pregunta bloqueante P-3. Sin esto, "leads orgánicos" no es medible y la NSM queda indefinida |
| Landings | Se cruzan con `Article.url` por ruta normalizada, no por query string |

### 5.4 WordPress (inventario, READ_ONLY)

| Aspecto | Definición |
|---|---|
| Auth | Application Password por sitio (`WP_<CC>_*`) |
| Base | Multisite: `/panama/wp-json/` para ese subsitio |
| Datos | id, url, slug, title, status, date, modified, categories, content (para conteo y hash), meta disponible |
| Prohibido | POST/PUT/PATCH/DELETE — bloqueado por `MutationGuard`, no por disciplina |
| Cloudflare | User-Agent explícito (`curl/8.7.1`) — ya documentado en el entorno; error 1010 si no |
| Fallo | Sitio sin credencial → `DataGap`; el mercado se marca `inventory: stale` y no se emiten decisiones `INTERVENE` para él |

### 5.5 Fuentes oficiales (exactitud)

| Aspecto | Definición |
|---|---|
| Propósito | Validar vigencia normativa antes de un brief fiscal |
| Mecanismo MVP | Lista blanca por mercado en `Market.officialSources`; el agente solo puede citar dominios de esa lista |
| Verificación | Toda cita debe traer URL + fecha de consulta. Sin URL → no se cita |
| Si no se puede verificar | El brief se emite con `NEEDS_DATA` en el campo `normative_validity` — nunca con una norma inventada |

### 5.6 LiteLLM (contrato del alias)

```yaml
# docker/litellm/config.yaml
model_list:
  - model_name: editorial-core          # ← el código SOLO conoce este nombre
    litellm_params:
      model: openai/gpt-6.1-sol
      api_base: https://api.openai.com/v1
      api_key: os.environ/OPENAI_API_KEY
      # Responses API + reasoning effort se fijan por request
```

| Regla | Implementación |
|---|---|
| El código pide `editorial-core` | Constante `EDITORIAL_CORE` en un solo archivo; test que falla si aparece un nombre de modelo real en `src/` |
| Niveles de razonamiento | `low` (clasificar/resumir), `medium` (investigación), `high` (auditoría, decisión, brief, borrador), `xhigh` (canibalización, evidencia contradictoria) — se pasa como parámetro por caso de uso, en una tabla declarativa |
| Aliases futuros | `editorial-fast`, `editorial-deep` **se documentan y no se implementan**; sin routing automático en MVP (requiere evaluaciones primero) |
| Alias inexistente | `fail closed`: la corrida se marca `PARTIAL` con `DataGap(llm.alias_missing)`. Nunca fallback silencioso a otro modelo |

---

## 6. Flujo de una ejecución diaria

Corre por mercado, en la zona horaria del mercado (`Market.timezone`), secuencial para no saturar cuotas. Determinista donde debe serlo.

```
06:00 local  ┌─ scheduler ──────────────────────────────────────────────┐
             │ encola monitor:<marketId> (idempotencyKey = fecha+mercado)│
             └────────────────────────┬─────────────────────────────────┘
                                      ▼
  PASO 1  INGESTA  (determinista, sin LLM)
    · WP inventory            → Article (hash de contenido, detección de cambios)
    · GSC 28d vs 28d previos  → MetricObservation(granularity=QUERY|PAGE)
    · GA4 28d vs 28d previos  → MetricObservation(sessions, engaged, leads)
    · DataForSEO              → SerpSnapshot + volume/difficulty de top queries
    · cada fallo              → DataGap (no rompe la corrida)

  PASO 2  DETECCIÓN  (determinista, sin LLM)
    · CTR_COLLAPSE       impresiones altas + CTR < umbral del cluster
    · POSITION_DROP      pérdida ≥ 5 posiciones en 30d
    · QUICK_WIN          posición 4–15 con volumen relevante
    · CANNIBALIZATION    ≥2 URLs del mismo mercado en la misma query
    · THIN_TRACTION      artículo nuevo (>14d) sin impresiones ni sesiones
    · GAP                demanda con volumen y sin URL que cubra la intención
    · UPDATE_STALE       norma cambiada o contenido > 12 meses en tema volátil
    → Opportunity[] con score y scoreParts (core)

  PASO 3  FILTRO DE COSTO  (determinista)
    · top N por score (N configurable por mercado; default 10)
    · descarta duplicados ya decididos en los últimos X días
    · si N > presupuesto de LLM del día → recorta y registra

  PASO 4  INTERPRETACIÓN  (═══ ÚNICO PUNTO CON LLM ═══)
    · entrada: packet cerrado con evidenceIds + datos del mercado
    · alias: editorial-core · reasoning: high (o xhigh si hay contradicción)
    · salida: JSON validado por Zod
        { intent, causes[{claim, evidenceIds[]}], temporality,
          commodityAssessment, recommendedType, confidence, risks, kpis }
    · VALIDADOR DE EVIDENCIA:
        - toda `claim` debe citar ≥1 evidenceId existente y del mismo mercado
        - claim sin evidencia → se elimina, y si era la base de la decisión → NEEDS_DATA
        - confidence se recalcula en core (el modelo no la fija solo)

  PASO 5  DECISIÓN  (determinista sobre salida validada)
    · aplica pesos 20/20/15/15/10/10/5/5 y penalizaciones
    · asigna CREATE | INTERVENE | MAINTAIN | DISTRIBUTE | DISCARD |
      NEEDS_DATA | TECHNICAL_REPAIR
    · fija reviewDate (+14d o +30d según tipo)

  PASO 6  PERSISTENCIA + AUDITORÍA
    · Decision(state=PROPOSED), DecisionEvidence[], RunLog

  PASO 7  NOTIFICACIÓN  (Google Chat)
    · resumen: estado por mercado, semáforo, top 5 acciones
    · enlace a la bandeja de aprobación
    · declara explícitamente los DataGap de la corrida

  PASO 8  AGENDA SEGUIMIENTO
    · crea FollowUpCheckpoint a 14/30/60 para cada decisión aprobada
```

**Sobre el modo BRIEF/DRAFT:** no corren a diario. Se disparan por aprobación humana de una decisión `CREATE` o `INTERVENE` (paso 7 del flujo de aprobación, §7). Un borrador **nunca** llega a WordPress: se entrega como documento para revisión.

**Estado de la corrida:** `OK` (sin huecos), `PARTIAL` (con huecos declarados), `FAILED`. Un `PARTIAL` es un resultado válido y honesto; un `FAILED` nunca se reporta como éxito.

---

## 7. Flujo de aprobación humana

MVP: se aprueban **decisiones y briefs**, no publicaciones. La mutación llega en fase posterior con su propio contrato (el de `alegra-blog-ie`, que ya está especificado).

### 7.1 Máquina de estados

```
                  ┌──────────┐
   detección ────▶│ PROPOSED │
                  └────┬─────┘
                       │ se arma el packet
                       ▼
              ┌──────────────────┐   rechazo    ┌──────────┐
              │ AWAITING_APPROVAL│─────────────▶│ REJECTED │
              └────────┬─────────┘              └──────────┘
                       │ aprueba                      │
                       ▼                              │ motivo
                ┌───────────┐                         ▼
                │ APPROVED  │◀─── supersede ───  (se registra)
                └─────┬─────┘
                      │ dispara BRIEF / DRAFT / FOLLOW_UP
                      ▼
              ┌───────────────┐
              │  EN EJECUCIÓN │  (solo lectura; produce documento)
              └───────────────┘
                       │  TTL vencido sin respuesta
                       ▼
                  ┌──────────┐
                  │ EXPIRED  │  (no se ejecuta nada)
              └──────────┘
```

### 7.2 El packet de aprobación (lo que ve la persona)

Un humano no puede aprobar lo que no puede auditar. El packet contiene, siempre, los 10 campos que el brief exige más el contexto:

| Campo | Contenido |
|---|---|
| Decisión | `CREATE` / `INTERVENE` / … |
| Puntuación | total + desglose por criterio (20/20/15/15/10/10/5/5) |
| Penalizaciones aplicadas | cuáles y cuánto restaron |
| Confianza | 0–1, con el motivo del valor |
| Evidencia | lista de `evidenceId` con su resumen y su fuente |
| Razones | afirmaciones **citadas** (claim → evidenceIds) |
| Datos faltantes | explícito; si bloquea → `NEEDS_DATA` |
| Riesgos | canibalización, intención, vigencia, contaminación de país |
| KPI y baseline | qué se espera mover y desde dónde |
| Fecha de revisión | +14 / +30 días |
| Acción solicitada | qué se autoriza exactamente (y qué **no**) |

### 7.3 Reglas no negociables

1. **Silencio = no.** Sin respuesta antes del TTL → `EXPIRED`, cero ejecución.
2. **Aprobación por alcance.** Se aprueba un packet, no un "modo". No existe "aprobar todo".
3. **Aprobación identificada.** `reviewer` es una persona, queda en `AuditLog`. No hay aprobaciones anónimas ni automáticas.
4. **Nada se autoaprueba.** Ni siquiera `MAINTAIN` ni `DISCARD` (son decisiones con consecuencia editorial).
5. **Reproponer requiere cambio.** Una decisión `REJECTED` no puede volver idéntica; si la evidencia cambió, es una decisión nueva con nueva evidencia.
6. **Canal.** MVP: Google Chat con enlace + API de aprobación. El webhook **notifica**; la aprobación se **registra** en Postgres con token firmado, TTL y un solo uso.
7. **Trazabilidad de la aprobación.** Se guarda *qué vio* la persona (`packetHash`), para poder demostrar después qué se aprobó exactamente.

### 7.4 Mutación (fuera del MVP, diseñada ya)

Cuando se autorice escribir, el flujo será el de `alegra-blog-ie`:

```
preflight (read-only, snapshot) → diff → aprobación humana → ejecución → postflight → audit log
```

Con `FAIL CLOSED`, `ALLOWLIST`, campos protegidos, `Minimum Necessary Mutation`, rollback e invariantes. **No se implementa en esta fase.**

---

## 8. Estrategia de pruebas

Objetivo doble: confianza alta **y cero consumo de APIs pagadas** en CI.

### 8.1 Pirámide

| Nivel | Qué cubre | Herramienta | Costo |
|---|---|---|---|
| **Unit (muchos)** | `core` completo: CTR, periodos, agregados, scoring, penalizaciones, reglas, clasificación de URL, degradación | Vitest | 0 |
| **Contract (medio)** | Cada conector contra **fixtures grabadas** (JSON real, sanitizado) | Vitest + MSW | 0 |
| **Integration (pocos)** | Worker + Postgres + Redis reales en contenedor | Testcontainers | 0 |
| **E2E (muy pocos)** | Corrida diaria completa con `FakeLLM` y conectores fixture | Vitest | 0 |
| **Smoke de despliegue** | Healthcheck, migraciones, arranque de los 5 contenedores | CI | 0 |

### 8.2 Reglas

- **Ningún test toca la red real.** Se fuerza con un `fetch` global que lanza si el host no es `localhost`/`127.0.0.1`.
- **El modelo está detrás de una interfaz.** `LlmClient` tiene dos implementaciones: `LiteLlmClient` (producción) y `FakeLlmClient` (determinista, respuestas canónicas por fixture). Los tests usan la segunda, siempre.
- **Golden files** para scoring: un set de oportunidades conocidas con su puntuación esperada. Si alguien cambia un peso sin querer, el test lo grita.
- **Fixtures versionadas** en `packages/connectors/src/__fixtures__/<source>/<caso>.json`, con un `README` que indica fecha de captura y mercado. Se regeneran manualmente, nunca en CI.

### 8.3 Tests no negociables (los que protegen el brief)

| ID | Test | Falla el build si… |
|---|---|---|
| T-1 | **Bloqueo de publicación** | Cualquier conector emite verbo ≠ GET/HEAD (se inspecciona la cola de peticiones del cliente) |
| T-2 | **No hay mutación posible** | `MutationGuard` no lanza en un POST simulado a WordPress |
| T-3 | **Aislamiento de países** | Un output del mercado `mx` contiene una URL/query/dominio de `es` |
| T-4 | **Toda decisión cita evidencia** | Existe una `Decision` no-`NEEDS_DATA` con 0 evidencia |
| T-5 | **No hay métricas inventadas** | Un número en el output no trazable a un `MetricObservation` |
| T-6 | **Trends ≠ volumen** | Un valor de `relative popularity` se persiste en `volume` |
| T-7 | **Sin secretos en el repo** | `gitleaks`/`trivy` encuentra un patrón de credencial |
| T-8 | **Alias único** | Aparece `gpt-6.1-sol` fuera de `litellm/config.yaml` |
| T-9 | **Degradación honesta** | Un conector caído produce corrida `OK` en lugar de `PARTIAL` con `DataGap` |
| T-10 | **Recuperación de jobs** | Un job interrumpido a mitad no duplica ni pierde decisiones (idempotencia por `idempotencyKey`) |
| T-11 | **Auditoría inmutable** | Un `UPDATE`/`DELETE` sobre `audit_log` tiene éxito |
| T-12 | **País nuevo sin programar** | Agregar `config/markets/xx.yaml` requiere tocar código para funcionar |

### 8.4 Quality gates de CI

`lint` → `typecheck` (strict, sin `any` implícito) → `unit` → `contract` → `integration` → `build` → `docker build` → `secret-scan` → verificación de que `core` no importa red/LLM.

Todo debe pasar para que Coolify despliegue. Un fallo de T-1 a T-12 bloquea el despliegue, no solo avisa.

---

## 9. Riesgos

| # | Riesgo | Prob. | Impacto | Mitigación |
|---|---|---|---|---|
| R-1 | **DataForSEO no está contratado** y el MVP se queda sin fuente primaria | Alta | Alto | Pregunta P-6. Mientras: piloto con GSC (evidencia propia) y declarar `NEEDS_DATA` en volumen. **No** sustituir con Ahrefs en silencio |
| R-2 | **Leads no medibles** por falta de mapeo de eventos GA4 | Alta | **Crítico** (es la NSM) | Bloqueante P-3. Sin esto no hay NSM, solo proxies |
| R-3 | Costo de LLM por corrida × 6 mercados × 30 días | Media | Medio | Top-N configurable, caché por `evidenceHash`, presupuesto diario declarado, `low` para clasificar |
| R-4 | Falsos positivos de canibalización | Alta | Medio | Exigir ≥2 URLs + misma intención; `xhigh` solo en casos contradictorios; revisión humana antes de fusionar |
| R-5 | Clasificación de URL por país errónea | Media | Alto | `basePath` por mercado + test de propiedad con URLs difíciles (`/panama/` vs `/panama-xyz/`) |
| R-6 | Contaminación entre países | Media | **Alto** (regla inamovible) | `marketId` obligatorio + T-3 + repository que no permite consultas sin mercado |
| R-7 | Latencia y huecos de GSC (2–3 días) | Alta | Bajo | Ventanas desplazadas y declaradas; `dataFreshnessDays` visible en el reporte |
| R-8 | Deriva de prompts sin trazabilidad | Media | Medio | `promptHash` en cada decisión; prompts versionados; cambio de prompt = revisión |
| R-9 | **Normativa desactualizada citada como vigente** | Media | Alto | Lista blanca de fuentes oficiales + fecha de consulta obligatoria + `NEEDS_DATA` si no se verifica |
| R-10 | Límites de WordPress/Cloudflare | Media | Medio | UA explícito, backoff, caché de inventario, corrida tolerante a fallos |
| R-11 | Coolify reinicia y pierde jobs | Media | Medio | BullMQ persistente + idempotencia + T-10 |
| R-12 | El corpus se porte como prompt y herede escritura/scraping | **Alta** | **Alto** | Cuarentena explícita: nada de `alegra-blog-ie` en el MVP; MutationGuard; T-1/T-2 |
| R-13 | España sin dominio confirmado | Alta | Alto (bloquea 1 de 6 mercados) | P-5 |
| R-14 | Dependencia de una sola persona para aprobar | Media | Medio | Cola con TTL y recordatorio; no se autoaprueba, pero se escala |

---

## 10. ADR inicial

Formato: decisión · contexto · alternativas descartadas · consecuencias.

### ADR-000 — Este documento

Arquitectura base del agente editorial multipaís. Sustituye al enfoque de "skills + prompts" por una aplicación con núcleo determinista y LLM confinado.

---

### ADR-001 — Monorepo TypeScript único (Node 22, pnpm)

**Contexto:** agentes, conectores, scoring y API comparten tipos. Un solo despliegue en Coolify.
**Decisión:** monorepo pnpm con `apps/*` y `packages/*`, TS strict de extremo a extremo.
**Descartadas:** (a) Python para el worker analítico — duplicaría modelos de datos y tipos; (b) repos separados — fricción de versionado para un equipo pequeño; (c) Next.js full-stack — no hay UI en el MVP.
**Consecuencias:** un solo `Dockerfile` multi-stage reutilizable; el tipado del dominio es la documentación viva. Costo: disciplina en workspaces.

---

### ADR-002 — El LLM no calcula; el código calcula

**Contexto:** el brief exige "no inventar métricas" y lista explícitamente qué se resuelve sin LLM.
**Decisión:** todo número nace en `packages/core` (puro, sin red, sin reloj, testeado con golden files). El modelo solo interpreta sobre un packet cerrado y su salida se valida contra evidencia.
**Descartadas:** (a) pedirle al modelo que puntúe directamente — no reproducible, no auditable, deriva entre corridas; (b) híbrido "el modelo propone y el código ajusta" — mismo problema con un paso extra; (c) fórmulas en SQL — invisibles para los tests unitarios.
**Consecuencias:** determinismo y auditabilidad reales. El prompt deja de ser la lógica de negocio. Costo: hay que escribir los detectores explícitamente.

---

### ADR-003 — LiteLLM como gateway con un solo alias, sin routing

**Contexto:** el brief fija `editorial-core` → `gpt-6.1-sol`, Responses API, reasoning medium, y prohíbe routing automático antes de tener evaluaciones.
**Decisión:** LiteLLM contenedor propio con `model_list` de un solo modelo. El código conoce únicamente la cadena `editorial-core`.
**Descartadas:** (a) SDK de OpenAI directo — acopla el código al proveedor y no prepara `editorial-fast`/`editorial-deep`; (b) routing por costo/calidad desde el día 1 — sin evaluaciones es adivinar; (c) alias por modo (`monitor-model`, `brief-model`) — multiplica configuraciones sin evidencia.
**Consecuencias:** cambiar de modelo es editar YAML, no código. Añadir `editorial-fast` después es aditivo. Costo: un contenedor más y una clave maestra que custodiar.

---

### ADR-004 — Registro de mercados como configuración versionada, no como enum

**Contexto:** el brief exige que agregar un blog sea configuración, no reprogramación. La contradicción C-3 muestra que hoy el multipaís está duplicado en 6 skills.
**Decisión:** `config/markets/*.yaml` validado por Zod al arrancar; se persiste la versión con hash en `market_config_versions`. Un mercado nuevo = un archivo.
**Descartadas:** (a) enum `Country` en TypeScript — obliga a recompilar y a tocar N `switch`; (b) tabla sembrada solo por migración — cambio de país pasaría por un despliegue de código; (c) improvisar por prompt — es lo que ya falla.
**Consecuencias:** T-12 se vuelve un test real (crear un YAML y ver que funciona). Costo: el schema Zod es un contrato estricto que hay que mantener.

---

### ADR-005 — READ_ONLY por construcción, no por instrucción

**Contexto:** el brief prohíbe mutar; el corpus asume escritura. Una prohibición en un prompt no es una garantía.
**Decisión:** cliente HTTP único con allowlist `GET|HEAD` compilada; cualquier otro verbo lanza antes de la red y se audita como `critical`. WordPress se implementa solo con métodos de lectura.
**Descartadas:** (a) confiar en el prompt/temperatura — no verificable; (b) un `.env` con `WRITE_ENABLED=false` — se puede cambiar en caliente por error; (c) no implementar el conector de WordPress — impide el inventario, que es fuente requerida.
**Consecuencias:** la primera versión **no puede** publicar aunque el modelo lo pida. Costo: la fase de mutación exigirá un gateway explícito y separado.

---

### ADR-006 — Contrato de evidencia obligatorio en toda salida del modelo

**Contexto:** riesgo de afirmaciones plausibles sin sustento.
**Decisión:** salida del modelo con esquema cerrado donde cada `claim` referencia `evidenceId`s existentes del mismo mercado. Un validador elimina claims sin evidencia; si la decisión dependía de ellas → `NEEDS_DATA`.
**Descartadas:** (a) texto libre + revisión humana — no escala y el sesgo de automatización gana; (b) confiar en `confidence` autodeclarada — el modelo es mal calibrador; (c) exigir cita a nivel de frase — demasiado rígido, ahoga la redacción del brief.
**Consecuencias:** cada decisión es rastreable hasta el dato. Costo: prompts más largos (hay que pasar evidencia) y más tokens.

---

### ADR-007 — Postgres es la verdad; Redis es solo tránsito

**Contexto:** BullMQ necesita Redis y hay tentación de cachear métricas ahí.
**Decisión:** todo dato de dominio y toda evidencia en Postgres. Redis solo colas, locks e idempotencia (TTL corto).
**Descartadas:** (a) Redis como caché de métricas — pierde procedencia y hace el reporte irreproducible; (b) solo Postgres sin colas — el scheduler perdería durabilidad; (c) un data warehouse — sobredimensionado para el MVP.
**Consecuencias:** reportes reproducibles y auditables. Costo: más carga de lectura en Postgres (mitigable con índices y materialización diaria).

---

### ADR-008 — Google vía cuenta de servicio (pendiente de tu confirmación)

**Contexto:** el brief pide OAuth (`GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN`); en la máquina ya existe y funciona una cuenta de servicio (`seo-growth-automations-claude.json`) con GSC y GA4. Contradicción C-5.
**Decisión propuesta:** cuenta de servicio. Menos secretos, sin caducidad de refresh token, alta de propiedad por delegación en GSC/GA4.
**Descartadas:** (a) OAuth de usuario — el token caduca y depende de una persona; (b) ambos caminos — duplica superficie de fallo.
**Consecuencias:** un secreto menos que rotar y un modo de fallo menos. **Requiere tu visto bueno** porque contradice la lista de secretos del brief.

---

### ADR-009 — Ningún test consume APIs pagadas

**Contexto:** requisito explícito del brief.
**Decisión:** conectores contra fixtures grabadas; `LlmClient` con `FakeLlmClient` determinista; `fetch` global bloqueado fuera de localhost. Las fixtures se regeneran a mano, con fecha y mercado registrados.
**Descartadas:** (a) "modo sandbox" del proveedor — DataForSEO no lo ofrece para todo; (b) tests con API real solo en `main` — costo impredecible y builds intermitentes; (c) grabación automática con VCR — filtra datos y se desactualiza en silencio.
**Consecuencias:** CI rápido, gratis y estable. Costo: las fixtures pueden envejecer; se versionan con fecha visible.

---

### ADR-010 — DataForSEO fuente primaria; Ahrefs fuera del MVP

**Contexto:** el brief lo fija; el corpus hace lo contrario (C-2).
**Decisión:** se implementa DataForSEO. Ahrefs no se integra en el MVP (ni se usa el token existente).
**Descartadas:** (a) seguir con Ahrefs porque ya está pagado — sería contradecir el brief y dejar el producto atado a un coste por llamada alto; (b) ambos en paralelo — doble implementación y dos verdades para el mismo volumen; (c) solo GSC — no hay volumen ni SERP.
**Consecuencias:** una sola fuente de demanda, declarada. **Si DataForSEO no está contratado, el MVP arranca degradado** (R-1) — decisión que te corresponde.

---

### ADR-011 — Seguimiento a 14/30/60 como entidad, no como recordatorio

**Contexto:** el brief exige revisar resultados a 14, 30 y 60 días; sin baseline no hay veredicto.
**Decisión:** `FollowUpCheckpoint` con `baseline` congelado al aprobar, `dueAt`, horizonte y veredicto (`WORKING|FLAT|REGRESSED|NEEDS_DATA`).
**Descartadas:** (a) recalcular el baseline al medir — mueve la meta y siempre "mejora"; (b) recordatorios en Google Chat sin persistencia — se pierden.
**Consecuencias:** el agente puede demostrar que una intervención funcionó. Costo: una tabla más y un job de cierre.

---

## 11. Plan por fases

| Fase | Entrega | Criterio de salida | Estado |
|---|---|---|---|
| **0 — Diagnóstico** | Este informe + inventario del corpus | Aprobado por ti | ✅ entregado |
| **1 — Arquitectura** | Este documento | Aprobado por ti | ⏳ esperando |
| **2 — Esqueleto verificable** | Monorepo, CI, Docker Compose, healthchecks, Prisma, registro de mercados con 1 mercado real, migraciones | `pnpm build && pnpm test` verde; 5 contenedores arriba; T-7 y T-12 pasando | pendiente |
| **3 — Ingesta READ_ONLY** | Conectores GSC + GA4 + WordPress + DataForSEO con fixtures; `MetricObservation` y `DataGap` | Corrida diaria que llena la BD sin LLM; corridas `OK`/`PARTIAL` honestas | pendiente |
| **4 — Detección y scoring** | Detectores deterministas + pesos 20/20/15/15/10/10/5/5 + golden files | Oportunidades puntuadas en los 6 mercados; T-5, T-6, T-3 verdes | pendiente |
| **5 — Interpretación con LLM** | LiteLLM, alias `editorial-core`, contrato de evidencia, validador | Decisiones con evidencia citada; claims sin evidencia bloqueados | pendiente |
| **6 — Aprobación + reporte** | Packet, Google Chat, bandeja, TTL, `AuditLog` | Un humano aprueba/rechaza y queda trazado; silencio = no | pendiente |
| **7 — Briefs y lead magnets** | Modos BRIEF / OPPORTUNITY / lead magnet | Brief completo por decisión aprobada | pendiente |
| **8 — Seguimiento** | Checkpoints 14/30/60 + veredictos | Reporte de resultados con baseline congelado | pendiente |
| **9 — Evaluaciones** | Set de evaluación de calidad; comparación de prompts y modelos | Base para decidir `editorial-fast` / `editorial-deep` | pendiente |
| **10 — Mutación (solo con autorización explícita)** | preflight → diff → aprobación → ejecución → postflight → rollback | Contrato de `alegra-blog-ie` implementado y probado | **fuera de alcance** |

Cada fase termina con evidencia ejecutada, no con una descripción.

---

## 12. Preguntas que realmente bloquean

Solo las que impiden escribir código correcto. Si las respondes, arranco la Fase 2 sin volver a preguntar.

**P-1 · ¿Dónde está el repositorio real?** 🔴
La carpeta indicada está vacía (0 archivos). Opciones: (a) lo subes/compartes y rehago la Fase 0 sobre él; (b) confirmas que el baseline es `C:\Users\ferna\.codex\skills\` (el corpus `ie-*` / `alegra-ie-*`) y trabajo con eso; (c) el repositorio existe en otra máquina o en GitHub y me das la ruta/URL. **Sin esto no sé qué reglas son canónicas.**

**P-2 · ¿Cuál es la North Star Metric?** 🔴
Brief: **leads orgánicos**. `ie-estrategia-editorial`: **sesiones con interacción** (con leads como "objetivo de negocio"). Definir cuál gobierna el scoring, el KPI de cada decisión y el reporte. Mi recomendación: leads orgánicos como NSM, sesiones con interacción como métrica de apoyo — pero es tu decisión, es un cambio de norte.

**P-3 · ¿Qué eventos de GA4 cuentan como "lead"?** 🔴
Necesito los nombres exactos por mercado (¿`generate_lead`? ¿`form_submit`? ¿`signup`? ¿por landing page o por evento con parámetro?). Sin esto la NSM no es medible y el agente solo puede reportar proxies.

**P-4 · ¿Cuenta de servicio o OAuth para Google?** 🟠
Ya hay cuenta de servicio funcionando (GSC + GA4). El brief especifica `GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN`. ¿Confirmas cuenta de servicio (ADR-008) o quieres OAuth?

**P-5 · ¿Cuál es el dominio y la ruta de España?** 🟠
Ningún archivo del corpus contiene la URL del blog IE España. ¿`blog.alegra.com/espana/`? ¿otro dominio? Es el dato base del registro de mercados y sin él no puedo clasificar URLs españolas ni configurar GSC/GA4/WordPress de ese mercado. ¿Y Panamá confirma `blog.alegra.com/panama/` como subsitio multisite?

**P-6 · ¿DataForSEO está contratado y con qué plan?** 🟠
No hay credenciales en el entorno (sí hay token de Ahrefs). El brief lo hace fuente primaria; sin cuenta el MVP nace degradado. Necesito: usuario/contraseña, y confirmar que el plan cubre SERP live + Labs + On-Page (el costo por llamada condiciona el diseño del presupuesto diario).

**P-7 · ¿Cómo se valida AEO en el MVP?** 🟠
El brief pide puntuar "potencial AEO" pero no incluye conector de visibilidad en LLM; el corpus resuelve esto interrogando ChatGPT/Perplexity/Gemini a mano. Opciones: (a) aproximar AEO con **People Also Ask** de DataForSEO (determinista, barato, sin conector nuevo) — mi recomendación; (b) integrar Brand Radar de Ahrefs (contradice ADR-010); (c) dejar AEO fuera del MVP y puntuar sobre 95.

**P-8 · ¿Quién aprueba y por qué canal?** 🟠
Google Chat ya tiene webhook configurado. ¿Basta con notificación en Chat + enlace a una bandeja web del API, o necesitas aprobar dentro de Chat? Y: ¿una sola persona o varias con roles por mercado?

**P-9 · ¿Dónde vive el código y cómo despliega Coolify?** 🟠
¿Repo GitHub nuevo (nombre/org)? ¿Coolify apunta a un monorepo con 4 Dockerfiles? ¿Postgres y Redis gestionados por Coolify o contenedores del stack (el brief sugiere contenedores)?

**P-10 · ¿`gpt-6.1-sol` está disponible en la cuenta con Responses API y `reasoning: effort`?** 🟡
Necesito confirmarlo antes de fijar `litellm/config.yaml`: nombre exacto del modelo en el proveedor y si expone niveles `low/medium/high/xhigh`. Si no los expone, el mapa de niveles cambia (no lo invento).

**P-11 · ¿Credenciales de WordPress para los 6 mercados?** 🟡
Hoy solo existe Panamá (`WP_PA_*`). El inventario editorial es fuente obligatoria; los otros 5 mercados necesitan su Application Password y su base de subsitio. ¿Los tienes o el MVP arranca con los que existan y declara `DataGap` para el resto?

---

## 13. Lo que NO hice (por instrucción)

- No implementé código.
- No desplegué nada.
- No borré, moví ni reemplacé ningún archivo — todo fue lectura.
- No resolví ninguna contradicción en silencio: C-1 a C-8 quedan abiertas, con propuesta pero sin decisión unilateral.
- No toqué `Quick Share`, ni la Papelera, ni la configuración de Hermes.
