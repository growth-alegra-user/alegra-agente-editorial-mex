# Motor diario de priorización IE México

El motor elige exactamente una recomendación en cada corrida: `update`, `create`
o `skip`. Es determinista, funciona en dry-run y no contiene operaciones para
crear, modificar o publicar contenido.

## Fuentes

- inventario WordPress paginado y normalizado;
- señales reales de Rank Math unidas por post ID;
- GSC actual y período anterior, cerrados en hoy menos dos días;
- sesiones, usuarios, vistas y sesiones con interacción de GA4;
- radar y cola editable de prioridades de Producto;
- historial de 45 días con tipo de trabajo, funnel y sector;
- política operativa `config/editorial-decision-policy.yaml` y su registro de
  fuentes históricas.

Si el inventario o Rank Math están incompletos, faltan períodos comparables de
GSC, GA4 no aporta sus métricas mínimas o no existe un contrato válido de
prioridades/historial, la decisión es `skip` y enumera los datos insuficientes.

## Decisión

Los candidatos se consolidan por artículo o intención. La puntuación suma quick
wins (posición 4–15), pérdidas, antigüedad, Rank Math, interacción de GA4,
demanda del radar, cercanía natural al producto, déficit mensual de funnel y
rotación sectorial; el esfuerzo resta. Antes del desempate por puntuación, el
motor selecciona el tipo de trabajo más deficitario para sostener 50 % de
optimización, 30 % de consolidación de clusters y 20 % de contenido nuevo.

Cuando varias URLs aparecen para la misma consulta, la recomendación queda
bloqueada hasta recibir un `intent_resolutions` explícito con `owner_url` y
`treatment`. Los clics no resuelven por sí solos la canibalización.

También bloquea candidatos sin fuentes primarias, con intención duplicada, que
requieran mutar directamente una publicación o que intenten publicar. El tope
es dos contenidos nuevos en siete días y toda salida mantiene `publish_blocked`
y `max_drafts_per_run: 1`.

## Uso

Con fuentes reales de solo lectura:

```bash
python -m tools.daily_editorial_engine \
  --history artifacts/editorial-history.json
```

Con un conjunto local reproducible:

```bash
python -m tools.daily_editorial_engine \
  --input tests/fixtures/daily_prioritization.json \
  --output-dir /tmp/ie-mexico-priorizacion
```

La salida contiene `decision.json` y `report.md`, con permisos privados. Dentro
del repositorio solo se permite `artifacts/`, que está ignorado por Git. El JSON
incluye puntuación, evidencia, explicación, descartes, datos insuficientes y un
brief con herramienta/lead magnet e interlinks. La consola solo imprime acción,
puntuación y ruta.

El historial es una lista JSON de acciones seleccionadas. Para aplicar el mix,
cada fila usa `work_type` (`optimization`, `cluster_consolidation` o
`new_content`) y puede incluir `selected_at` ISO para el límite semanal. Los
campos `funnel` (`TOFU`, `MOFU` o `LEAD_MAGNET`) y `sector` continúan regulando
el balance editorial dentro del tipo priorizado.
