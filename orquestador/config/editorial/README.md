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

- **Search Console: sí.** Es la única fuente de demanda. Gratis y es la evidencia
  de cómo rinde Alegra.
- **DataForSEO: no.** Prohibido en el pipeline. Se consultó una vez a mano para
  calibrar y no se vuelve a usar.
- **Ahrefs: fuera del camino automático.** Si algún día se necesita volumen, se
  pide a mano y se paga una vez.
- Consecuencia: un artículo nuevo no se aprueba por «volumen ≥ 500», se aprueba
  por **impresiones en GSC de consultas que ninguna URL propia cubre**.

## Regla de escritura

El agente nunca escribe por iniciativa propia fuera del ciclo desplegado. Si algo
quedó mal en una entrada, se explica y se le da el comando a Fernanda.
