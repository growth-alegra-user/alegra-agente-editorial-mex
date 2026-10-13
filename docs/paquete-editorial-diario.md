# Generador del paquete editorial diario IE México

El generador consume `decision.json` del motor diario y materializa un paquete
editorial en dry-run. No se conecta a WordPress, no genera imágenes y no escribe
metadata de Rank Math.

## Contratos de entrada

- **decision**: acción `create` o `update`, brief completo y
  `publish_blocked=true`.
- **research**: al menos cinco fuentes mexicanas oficiales verificadas, claims de
  producto aprobados y destinos comerciales aprobados.
- **inventory**: snapshot real y completo. Todos los interlinks del artículo
  deben existir exactamente en este inventario.
- **draft**: entrega estructurada del productor editorial que recibió las siete
  skills completas.
- **existing**: obligatorio para `update`; contiene post ID, título, slug y HTML
  Gutenberg original.

En una actualización, el generador no acepta un cuerpo reescrito libremente:
aplica una lista de reemplazos exactos sobre el HTML original. Los bloques y
fragmentos no incluidos permanecen sin cambios.

## Ejecución

```bash
python -m tools.daily_editorial_package \
  --decision artifacts/daily-prioritization/decision.json \
  --research artifacts/daily-research/research.json \
  --inventory artifacts/inventory-radar/snapshot.json \
  --draft artifacts/daily-draft/draft.json \
  --output-dir artifacts/daily-package/run-id
```

Para `update`, agregar `--existing artifacts/daily-draft/existing.json`.

La salida solo puede estar dentro de `artifacts/` —ignorado por Git— o fuera del
repositorio. Los archivos se crean con permisos privados:

- `brief.json`
- `article.html`
- `metadata.json`
- `cover-spec.json`
- `infographic-brief.json`
- `value-asset.json`
- `rank-math-proposal.json`
- `manifest.json`
- `validation.md`

## Gates bloqueantes

El estado es `blocked` si faltan evidencias, el score interno es menor a 75, el
slug contiene un año, existe una intención/título duplicado, un interlink no está
en el inventario, las FAQs no usan un único bloque nativo Rank Math, falta un
recurso de valor o un brief visual, se intenta usar un claim no aprobado o una
URL no respaldada.

La metadata de Rank Math queda siempre como propuesta con estado
`AWAITING_RANK_MATH_APPROVAL`; `api_payload` es nulo. `publish` permanece
bloqueado por código.
