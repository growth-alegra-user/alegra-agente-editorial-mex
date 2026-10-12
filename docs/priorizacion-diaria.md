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
- historial mensual de funnel y sectores.

Si el inventario o Rank Math están incompletos, faltan períodos comparables de
GSC, GA4 no aporta sus métricas mínimas o no existe un contrato válido de
prioridades/historial, la decisión es `skip` y enumera los datos insuficientes.

## Decisión

Los candidatos se consolidan por artículo o intención. La puntuación suma quick
wins (posición 4–15), pérdidas, antigüedad, Rank Math, interacción de GA4,
demanda del radar, cercanía natural al producto, déficit mensual de funnel y
rotación sectorial; el esfuerzo resta. Los empates se resuelven siempre en el
mismo orden estable.

Cuando varias URLs aparecen para la misma consulta, solo una puede ser la
recomendación: se escoge como canónica la de más clics y la evidencia conserva
las URLs competidoras y la justificación. La decisión no autoriza ejecutar esa
consolidación.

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

El historial mensual es una lista JSON de acciones ya seleccionadas con los
campos `funnel` (`TOFU`, `MOFU` o `LEAD_MAGNET`) y `sector`. El objetivo de
distribución es 40/40/20.
