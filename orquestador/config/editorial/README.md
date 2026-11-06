# Skills editoriales del programa IE

Copia literal de las skills de Fernanda (`~/.codex/skills/`), versionadas con el
código para que el agente las use como instrucciones de cada etapa. **No se
reescriben aquí**: si cambia un criterio editorial, se cambia la skill y se
commitea; el código solo la lee.

## Qué etapa usa cada una

| Etapa | Skill | Qué produce |
|---|---|---|
| **1. Estrategia** | `ie-estrategia-editorial` | crear / intervenir / mantener / descartar · funnel · activo diferencial · riesgo de canibalización · prioridad |
| **2. Auditoría on-page** | `on-page-seo-auditor` | keyword dueña · secundarias · long tails · entidades · desajustes · brecha competitiva |
| **3. Brief** | `ie-estrategia-editorial` (MODO D) + skill del país | brief con la estructura de 9 bloques y las secundarias asignadas a cada sección |
| **4. Redacción** | `alegra-blog-ie` + `alegra-base` + skill del país | artículo con voz IE y formato visual (tarjeta, tabla, bloque de respuesta) |
| **5. Puertas** | código, no modelo | respuesta directa · keyword en título/H1/primer párrafo · secundarias en su sección · tabla o cálculo · fuentes · sin pérdida · H1 ≠ meta título · slug intacto |

## Skill por mercado

| Mercado | Skills |
|---|---|
| México | `ie-mex-editorial-agent` · `alegra-ie-mex` · `ie-mexico-prompt-maestro` |
| Panamá | pendiente de incorporar (`ie-panama`) |
| Venezuela | pendiente de incorporar |

## Política de datos (decidida el 6-nov-2026)

- **Search Console: sí, siempre.** Evidencia de cómo rinde Alegra: clics,
  impresiones, CTR, posición y consultas. Es la que manda para decidir.
- **Ahrefs: sí, como hoy.** Una llamada por mercado y día para el volumen, con
  caché de 24 h. Es la única fuente de volumen del sistema.
- **DataForSEO: no.** Prohibido en el pipeline, en cualquier etapa y con
  cualquier justificación. Si alguna vez se necesita, se consulta a mano, fuera
  del agente, y se paga una vez.

Verificado el 6-nov-2026: el código que corre hoy **no contiene DataForSEO en
ninguna forma**. El ciclo usa solo `gsc.ts` y `ahrefs.ts`. Las menciones que
quedan están en documentación antigua y en el texto de la propia skill
`on-page-seo-auditor`, que se conserva tal cual por ser la fuente original.

## Regla de escritura

El agente nunca escribe por iniciativa propia fuera del ciclo desplegado. Si algo
quedó mal en una entrada, se explica y se le da el comando a Fernanda.
