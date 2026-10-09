# MODO I — Monitoreo SEO + AEO × Blog IE (blog.alegra.com)

## Para qué sirve

Sistema de inteligencia de performance para el blog IE de Alegra. Combina datos SEO reales (posiciones, tráfico, pérdidas, quick wins, canibalización, competidores) con monitoreo AEO (qué citan los LLMs cuando un empresario pregunta sobre gestión de su negocio, si blog.alegra.com aparece como fuente).

El output siempre termina en acciones editoriales concretas.

---

## Fuentes de datos disponibles

| Fuente | Qué da | Cuándo usarla |
|---|---|---|
| **Ahrefs MCP** | Posiciones, tráfico, backlinks, GSC data | Fuente primaria — siempre que esté disponible |
| **GSC vía Ahrefs** | Clics reales, impresiones, CTR, posición promedio | Para validar tráfico real y detectar pérdidas |
| **Scraping SERP directo** | Quién rankea, featured snippets, PAA | Para ver la SERP real de keywords específicas |
| **Consultas a LLMs** | Qué responde cada modelo, si cita blog.alegra.com | Para el componente AEO |

**Fallback:** si Ahrefs no retorna datos, usar scraping SERP + búsquedas web. Nunca dejar el monitoreo vacío.

---

## PROCESO — Dos bloques: SEO y AEO

### BLOQUE 1 — Monitoreo SEO

#### I-SEO-1: Ranking tracking por país

Target Ahrefs: `blog.alegra.com/[país]/` (prefix mode) o `blog.alegra.com/` (subdomains)

Para cada país relevante, identifica:
- **Top 10 keywords por tráfico** — subiendo, bajando o estables
- **Keywords en posición 4–15** — quick wins con mayor potencial de impacto
- **Keywords que perdieron 5+ posiciones en 30 días** — artículos en riesgo
- **Keywords sin artículo claro** — posible canibalización

```
RANKING SNAPSHOT — BLOG IE [PAÍS] — [FECHA]

TOP KEYWORDS POR TRÁFICO
Keyword | Posición actual | Cambio 30d | Artículo | Sector | Acción sugerida
[tabla]

QUICK WINS (posición 4–15)
Keyword | Posición | Artículo | Por qué es recuperable | Acción
[tabla]

EN CAÍDA (−5 posiciones o más)
Keyword | Pos. antes | Pos. ahora | Artículo | Causa probable | Prioridad
[tabla]
```

#### I-SEO-2: Diagnóstico de tráfico orgánico

Usa `site-explorer-metrics-history` para tendencia de 90 días de blog.alegra.com.

Identifica:
- ¿Hay caída sostenida? ¿En qué período comenzó?
- ¿Hay países que crecen mientras otros caen?
- ¿Hay artículos con dependencia de tráfico peligrosa (un artículo concentra demasiado)?
- ¿Hay categorías o sectores que concentran el tráfico vs. los que no rinden?

#### I-SEO-3: Análisis de canibalización

Señales en blog IE:
- Dos artículos del mismo país compiten por la misma keyword de gestión
- Un artículo de IE y uno de SAD compiten por la misma keyword (riesgo: confunde al Google sobre el ICP)
- CTR anormalmente bajo para una keyword con alta impresión

Para cada caso:
- Cuál artículo debe ser el canónico
- Qué hacer con el otro: redirigir, fusionar, diferenciar ángulo (empresario vs. contador), cambiar keyword

#### I-SEO-4: Benchmarking vs competidores IE

Competidores por país a monitorear:

| País | Competidores a monitorear |
|---|---|
| COL | siigo.com/blog, buk.co/blog, actualicese.com (artículos para empresarios) |
| MEX | aspel.com.mx/blog, contpaqi.com/blog, entrepreneur.com/es, forbes.com.co |
| CRI | (mercado con poca competencia directa — oportunidad de dominar) |
| DOM | (mercado emergente — verificar con usuario quién compite) |
| LATAM | entrepreneur.com/es, businessinsider.mx, expansión.mx |

Para keywords en posición 2–10 donde un competidor ocupa el #1:
- ¿Qué tiene el competidor que nosotros no? (longitud, sector específico, datos, formato)
- ¿Qué acción editorial cierra esa brecha?

```
BENCHMARKING — BLOG IE [PAÍS]

Keyword | Nuestra pos. | Competidor #1 | URL competidor | Gap identificado | Acción
[tabla]
```

---

### BLOQUE 2 — Monitoreo AEO

#### I-AEO-1: Consultas a LLMs sobre temas de gestión pyme

Para los 5–10 temas más relevantes del blog IE (por tráfico o importancia estratégica), consultar a ChatGPT, Perplexity y Gemini desde la perspectiva del empresario:

**Queries a ejecutar (adaptar al país):**
```
- "¿Cómo llevo la contabilidad de [sector] en [país]?"
- "¿Cuánto me cuesta contratar un empleado en [país]?"
- "¿Qué software contable recomiendas para [sector] en [país]?"
- "¿Cómo calculo el punto de equilibrio de mi negocio?"
- "¿Qué impuestos paga una pyme en [país]?"
- "¿Cómo hago la nómina de mi empresa en [país]?"
```

Para cada consulta, registrar:
- ¿Aparece blog.alegra.com como fuente citada? (sí / no / parcialmente)
- ¿Qué fuente cita en su lugar?
- ¿La respuesta es correcta, incompleta o incorrecta para el contexto del empresario?
- ¿Qué elemento de nuestro artículo debería ser citado pero no lo es?

#### I-AEO-2: Tabla de visibilidad blog IE en LLMs

```
VISIBILIDAD AEO — BLOG IE [PAÍS] — [FECHA]

Tema / Query | ChatGPT | Perplexity | Gemini | Fuente citada (si no es Alegra) | Gap
[tabla]

RESUMEN:
- blog.alegra.com citado: [N] de [total] queries
- Fuente que más nos desplaza: [dominio]
- Temas donde no aparecemos y deberíamos: [lista]
```

#### I-AEO-3: Detección de gaps AEO para IE

Un gap AEO en IE existe cuando:
1. La IA responde sobre gestión pyme sin citar blog.alegra.com
2. La IA cita a un competidor (Siigo, Aspel, Buk) en lugar del blog IE
3. La IA da una respuesta genérica cuando nuestro artículo tiene una respuesta específica por sector
4. La IA no tiene respuesta clara para una query frecuente del empresario

Para cada gap, genera:
- **Tipo:** respuesta incorrecta / incompleta / cita competidor / no responde
- **Artículo blog IE relacionado:** URL (si existe)
- **Acción editorial:** añadir definición directa al inicio / tabla por sector / FAQ específica / crear artículo nuevo

#### I-AEO-4: Brand Radar (si disponible en Ahrefs)

Si el conector tiene acceso a `brand-radar-*`:
- Consulta menciones de `blog.alegra.com` vs Siigo/Aspel/Buk en LLMs
- Consulta `brand-radar-cited-pages` para ver qué páginas del blog IE son citadas
- Consulta `brand-radar-sov-history` para tendencia de Share of Voice en IA

---

## OUTPUT CONSOLIDADO DEL MODO I

```
MONITOREO SEO + AEO — BLOG IE [PAÍS(ES)] — [FECHA]

══════════════════════════════════════════════
RESUMEN EJECUTIVO
══════════════════════════════════════════════
Estado SEO: [🟢 estable / 🟡 en riesgo / 🔴 en caída]
Estado AEO: [🟢 visible / 🟡 parcial / 🔴 invisible en IA]
Acción más urgente: [1 línea]

══════════════════════════════════════════════
BLOQUE SEO
══════════════════════════════════════════════
[ranking snapshot]
[quick wins]
[artículos en caída]
[canibalización: IE vs IE y IE vs SAD]
[benchmarking competidores pyme]

══════════════════════════════════════════════
BLOQUE AEO
══════════════════════════════════════════════
[tabla de visibilidad en LLMs]
[gaps AEO detectados — perspectiva empresario]
[brand radar si disponible]

══════════════════════════════════════════════
PLAN DE ACCIÓN EDITORIAL — PRIORIZADO
══════════════════════════════════════════════
# | Acción | Tipo | Artículo/URL | Sector | Impacto | Esfuerzo | Urgencia | Skill
─────────────────────────────────────────────
1 | [acción concreta] | SEO/AEO | [URL] | [sector] | Alto | Bajo | INMEDIATO | alegra-blog-ie
2 | ...
[tabla completa, máx 10 acciones]

PRÓXIMO MONITOREO RECOMENDADO: [fecha]
```

---

## Tipos de acciones que genera este modo

| Señal detectada | Acción editorial | Skill |
|---|---|---|
| Artículo en posición 4–8 sin featured snippet | Añadir definición directa + tabla por sector | `alegra-blog-ie` |
| Artículo perdió 5+ posiciones | Auditoría + actualización de contenido y datos | `alegra-blog-ie` |
| Dos artículos compiten por la misma keyword | Fusión o diferenciación de ángulo (sector o ICP) | `alegra-blog-ie` |
| Artículo IE vs artículo SAD compiten | Diferenciar ángulo: empresario (IE) vs contador (SAD) — uno de los dos debe ganar | Coordinar ambos equipos |
| Competidor #1 en keyword de gestión pyme | Reescritura con análisis de gap + sector específico | `alegra-blog-ie` |
| LLM no cita blog IE sobre gestión pyme | Mejora AEO: definición directa, FAQ, tabla sectorial | `alegra-blog-ie` |
| LLM cita a Siigo o Aspel en lugar de blog IE | Mejorar estructura AEO del artículo correspondiente | `alegra-blog-ie` |
| Sector sin artículos en blog IE con demanda real | Crear artículo nuevo (brief Modo D) | `alegra-blog-ie` |
| Cluster con tráfico pero sin calculadora | Crear lead magnet (brief Modo H) | `ie-calculadora` |
