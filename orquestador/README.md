# Orquestador editorial IE

Servicio del orquestador: detecta oportunidades con datos reales, decide con evidencia,
prepara brief, artículo HTML, infografía y validación, y guarda el estado de cada trabajo.

## Relación con el resto del repositorio

Este directorio convive con el agente editorial en Python (`workflows/`, `tools/`, `skills/`)
sin compartir código: son dos implementaciones del mismo objetivo y ambos respetan la
misma política editorial y las mismas skills. Nada de `workflows/` ni `tools/` depende de
este directorio, y este no depende de Python.

- Se puede instalar y probar por separado: `cd orquestador && npm install && npm run check`.
- El despliegue usa `orquestador/Dockerfile` con contexto de build `orquestador/`.
- El estado, las propuestas y los respaldos viven en `orquestador/data/` (ignorado por Git;
  en el servidor es un volumen persistente).
- Documento de despliegue: [`docs/DESPLIEGUE-COOLIFY.md`](docs/DESPLIEGUE-COOLIFY.md).
- Prueba sin coste ni credenciales: `node scripts/ciclo.ts --market=mx --offline`.

---

# Agente Editorial IE — Bloque 1: Alertas SEO

Motor determinista de alertas SEO para los blogs de Inteligencia Empresarial de Alegra.
Corre en local, sin Docker, sin base de datos y sin modelo de lenguaje.

## Qué hace hoy

- Lee Google Search Console (**solo lectura**) con cuenta de servicio.
- Lee GA4 (**solo lectura**) para la **NSM satélite**: sesiones y sesiones con interacción, por mercado.
- Compara 28 días contra los 28 anteriores, por página.
- Detecta cuatro señales: CTR roto, caída de posición, pérdida de clics y quick wins.
- Aísla cada mercado por host y ruta (`blog.alegra.com/mexico` ≠ `www.alegra.com/mexico`).
- Consolida las variantes de una misma página (anclajes `#`, http/https, query) sumando sus métricas.
- Puntúa sobre 100 con los pesos del brief y declara qué criterios no puede calcular.
- Enriquece con DataForSEO: volumen real, SERP en vivo y People Also Ask.
- Escribe un reporte en Markdown y un JSON con toda la evidencia.

### Las dos métricas

| Métrica | Fuente | Estado |
|---|---|---|
| **NSM satélite** — sesiones y sesiones con interacción | GA4 (propiedad 337862810 «Blog Alegra», filtrada por ruta) | Conectada |
| **Leads** | Formularios de HubSpot dentro de las herramientas | **Pendiente** — se conecta aparte |

## Qué NO hace (a propósito)

- No publica, no modifica WordPress, no toca Rank Math.
- No llama a ningún modelo: ninguna cifra del reporte viene de una IA.
- No inventa métricas: si falta una fuente, lo dice en «Limitaciones».

## Requisitos

- Node.js 22.18 o superior (probado en Node 26).
- Una cuenta de servicio de Google con acceso a Search Console.

## Instalación

```bash
npm install
```

## Uso

```bash
# 1. apuntar a la cuenta de servicio (no es un secreto, es una ruta)
export GSC_SA_PATH="C:/ruta/cuenta-servicio.json"

# 2. ver los mercados configurados
node src/cli.ts mercados

# 3. generar alertas de un mercado
npm run alertas -- --market=mx

# 4. orquestar todos los mercados activos
npm run orquestar -- --concurrency=3 --budget=2

# 5. con una fecha fija, para reproducir un reporte
npm run alertas -- --market=mx --now=2026-10-28

# 6. sin red, contra fixtures locales
npm run alertas -- --market=mx --offline
```

El reporte queda en `data/reportes/<mercado>-<fecha>.md` y el JSON con la evidencia en
`data/reportes/<mercado>-<fecha>.json`.

## Calidad

```bash
npm run typecheck   # TypeScript strict, sin errores
npm test            # 66 pruebas, sin red y sin APIs de pago
```

## Orquestador

`npm run orquestar` corre todos los mercados activos en paralelo con concurrencia y
presupuesto acotados, y produce un reporte consolidado.

- **Mercados activos:** `mx`, `pa`, `cr`, `do`, `co`, `ve`.
- **Inactivos:** `es` (lo lleva otro equipo; la config se conserva con `"active": false`).
- **Backlog único** de máximo 12 acciones, ordenado por `impacto × urgencia ÷ esfuerzo`.
- **Un mercado que falla no tumba la corrida**: se reporta aparte.
- **Presupuesto** (`--budget=USD`): al agotarse se omite DataForSEO y se declara el hueco.

## Agregar un mercado

Un archivo en `config/markets/<id>.json`. No hay que tocar código.
Si falta un campo obligatorio, el cargador lo reporta al arrancar en lugar de
ignorarlo en silencio.

## Estructura

```
config/markets/     registro de mercados (un JSON por país)
src/core/           métricas, periodos, detectores, puntuación, clasificación por país
src/connectors/     GSC (JWT RS256 con node:crypto, sin dependencias)
src/pipeline/       orden: filtrar país → unir periodos → detectar → puntuar
src/report/         reporte en Markdown
src/cli.ts          interfaz de línea de comandos
scripts/            captura de fixtures reales para pruebas offline
test/               28 pruebas con node:test
docs/               diagnóstico, arquitectura y ADRs
```

## Reglas de diseño que no se negocian

1. **País primero.** Toda consulta se filtra por mercado antes de calcular nada.
2. **La acción no sale de la puntuación.** Una URL existente se interviene; crear
   solo aplica cuando se demuestra que no existe URL que cubra la intención.
3. **Sin cobertura no hay decisión.** Por debajo del 60% de criterios calculables la
   acción es `NEEDS_DATA`.
4. **READ_ONLY por construcción.** El conector no tiene funciones de escritura.

## Pendiente (siguiente bloque)

- Leads vía formularios de HubSpot dentro de las herramientas.
- WordPress: inventario y edad del artículo (para detectar «sin tracción»).
- LiteLLM + alias `editorial-core` para interpretación y briefs.
- Calibración de quick wins (131 en Colombia es demasiado ruido).
