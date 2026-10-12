# Inventario real y radar base IE México

El inventario consulta WordPress mediante GET autenticado con WP_AUTH_HEADER recibido solo por entorno. El radar genera señales y recomendaciones locales; no crea artículos, no optimiza entradas y no publica. Publish permanece bloqueado por código y configuración.

## Ejecutar

```bash
.venv/bin/python -m workflows.radar.inventory_radar
```

La salida estándar muestra exclusivamente estado, totales por estado, completitud de Rank Math y carpeta de salida. No muestra títulos, IDs, extractos, keywords ni metadatos de entradas privadas. La carpeta predeterminada es `artifacts/inventory-radar/<fecha-UTC>/`, ignorada por Git. Se puede usar `--output-dir` fuera del repositorio; dentro de él solo se admite `artifacts/`. Cada ejecución exige una carpeta nueva.

- `snapshot.json`: inventario normalizado, totales, procedencia de consultas y hashes de las skills.
- `radar.json`: señales para revisión y recomendaciones estructuradas.
- `report.md`: reporte editorial local, con razones y evidencia.

Los archivos contienen metadatos privados de borradores: permisos 0600 y carpeta 0700. No copiarlos a documentación versionada ni ejecutar git add -f. Las rutas no ignoradas del repositorio se rechazan. Los datos pasan por el filtro de credenciales antes de persistirse. El reporte Markdown tampoco debe compartirse sin revisar qué información privada contiene.

## Lectura y completitud

`WordPressClient.list_posts` pagina por cada estado: `publish`, `draft`, `pending`, `future`. `WordPressInventoryClient` restringe su transporte a GET de la colección de posts y bloquea las operaciones de escritura heredadas. No se ejecuta OPTIONS porque la colección ya utiliza el contrato REST comprobado.

Cada GET solicita context=edit y `_fields` con ID, status, type, slug, título, link, date/date_gmt, modified/modified_gmt, categorías, etiquetas, featured_media y extracto. No solicita content, meta, author, password o cookies. Si el servidor devuelve content pese a la proyección, rechaza la respuesta; ninguna comprobación de esta fase requiere el cuerpo completo.

La completitud requiere cabeceras `X-WP-Total` y `X-WP-TotalPages`, paginación coherente, totales estables, todas las páginas, número de filas coincidente, IDs únicos y estados correctos. Cambio de totales durante la lectura, duplicados entre páginas/estados, límite excedido, error HTTP o normalización inválida descartan los posts parciales. El snapshot queda complete=false, los totales no verificables se registran como null y el radar no produce recomendaciones.

Los límites de páginas y tamaño se configuran en `editorial-policy.yaml`. Los totales estables no constituyen una transacción de base de datos: si hay cambios simultáneos que no alteran totales, podrían pasar inadvertidos. Repetir la lectura ante cambios editoriales durante la ejecución.

## Modelo normalizado

Cada post contiene:

- post_id, title, slug, status, canonical_url;
- primary_keyword, seo_score, modified_at, content_type;
- categories, tags, published_at, featured_media, excerpt;
- focus_keyword, is_noindex y seo_evidence.

`canonical_url` procede de `link` REST y se valida como URL de México. No significa que se haya inspeccionado la etiqueta canonical del HTML. `content_type` corresponde al tipo WordPress post, no a una clasificación editorial inferida. Categories y tags son IDs reales; no se descargan sus nombres.

Las fechas normalizadas usan UTC y las fechas del reporte se muestran en Ciudad de México. published_at procede de date_gmt; puede ser null en borradores y representa la fecha prevista en entradas future. La fecha de modificación solo sirve como señal de antigüedad; no prueba obsolescencia normativa.

## Rank Math por lotes

`RankMathReader.read_many` recorre la ruta real rankmath/v1/links/posts una vez por colección, con paginación y unión exacta por post_id. No hace búsquedas individuales ni lee títulos/cuerpos adicionales. Conserva seo_score solo si es entero 0–100, focus_keyword si está disponible e is_noindex si es booleano. primary_keyword es el primer término separado por coma de focus_keyword; conserva también el campo original.

Los scores nunca se calculan ni actualizan. Una fila de otro ID no enriquece el post. Coincidencias duplicadas quedan ambiguas, sin score. Resultados no encontrados se distinguen de lectura fallida o limitada mediante reason; los campos quedan no disponibles, sin inferir ausencia definitiva. El enriquecimiento SEO es opcional: WordPress completo con Rank Math parcial puede alimentar el radar, pero marca rank_math_complete=false y conserva la limitación. Un fallo del inventario WordPress sí bloquea siempre el radar.

## Señales para revisión

El radar detecta slug repetido, keyword principal repetida, similitud alta de títulos, intención potencialmente duplicada por tokens del título, antigüedad, score ≤75, keyword no disponible e imagen destacada ausente (featured_media=0).

Todos los hallazgos son `review_signal`, con confirmed_cannibalization=false. La similitud es heurística basada únicamente en metadatos; no se declara canibalización definitiva, duplicación de cuerpos, intención SERP confirmada o necesidad de fusionar/crear redirects. El umbral de títulos, solapamiento y antigüedad se configura en la política. Un score no disponible no se clasifica como score bajo; una keyword no disponible no se declara definitivamente ausente.

## Cola y recomendaciones

`config/product-topics.yaml` es una cola editable vacía, sin temas inventados:

```yaml
topics: []
regulatory_changes: []
seo_opportunities: []
```

Cada item recibido necesita title, primary_keyword, intent, evidence (referencia al insumo real), urgency, impact y effort. Los tres últimos son enteros de 1 a 3 para priorizar urgencia × impacto / esfuerzo, nunca para representar demanda SEO o score Rank Math. Puede indicar post_id para una optimización explícita; debe existir en el inventario.

El selector combina estas tres colas con oportunidades observadas de actualización. Recomienda `new_article` cuando un insumo recibido no tiene coincidencia en los metadatos, u `optimize` con post_id obligatorio cuando existe un destino. Los solapamientos se marcan para revisión; el algoritmo no autoriza una edición ni decide fusiones. Agrupa recomendaciones sobre un mismo post conservando motivos y evidencias.

Sin insumos recibidos no inventa artículos nuevos: puede recomendar optimizaciones basadas en señales reales del inventario. Una cola inválida o inventario incompleto, inconsistente o vencido bloquean recomendaciones. Estas recomendaciones de lectura no cambian las restricciones del pipeline de producción: editar una entrada publicada sigue requiriendo un flujo y autorización adecuados.

## Fuentes configuradas

`config/radar-sources.yaml` registra SAT, DOF, IMSS, Gobierno de México, Banxico y Cámara de Diputados. Esta fase no realiza scraping ni consulta ninguna fuente externa. Los cambios normativos y oportunidades SEO provienen de insumos entregados, no de una investigación inventada.

La normalización de este inventario de metadatos es diferente del inventario histórico del pipeline de producción, que exige cuerpos para comparar duplicación de contenido. No convertir un snapshot de metadatos en una prueba de cuerpos únicos. Una comprobación posterior concreta podrá solicitar únicamente los cuerpos necesarios con autorización de lectura.

## Verificación real

El 12 de octubre de 2026 se obtuvo un inventario completo:

| Estado | Total |
|---|---:|
| Publicados | 483 |
| Borradores | 25 |
| Pendientes | 0 |
| Programados | 0 |
| Total | 508 |

La ejecución utilizó 8 GET WordPress (todos HTTP 200) y 5 GET del lector Rank Math. Rank Math completó la colección. No se descargaron cuerpos, no hubo scraping externo ni escrituras en WordPress. Los snapshots y reportes privados permanecen ignorados por Git. Estos totales corresponden a la captura y pueden cambiar posteriormente.

Las pruebas automatizadas usan mocks: cubren paginación, completitud, normalización, unión SEO, señales, decisiones con ID, fallos que bloquean el radar y salidas privadas. No acreditan una escritura o publicación real.
