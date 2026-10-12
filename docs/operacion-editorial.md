# Operación editorial IE México

El flujo implementa `radar → selección → brief con skills completas → investigación → redacción → activos → auditoría → validaciones → borrador → postflight`. No se ha generado un artículo real ni contactado WordPress para verificar esta implementación.

## Modos y límites

| Modo | Comportamiento |
|---|---|
| `dry-run` (predeterminado) | Sin cliente WordPress, credenciales ni red automática. Produce manifiesto y reporte local. Los probes offline son evidencia ficticia explícita. |
| `draft` | Solo crea un borrador o actualiza un ID explícito cuyo estado actual sea `draft`. Máximo una mutación de entrada por ejecución. |
| `publish` | Rechazo incondicional antes de selección, proveedores, credenciales o red; también bloqueado en el cliente. |

No ejecutar `draft` durante la tarea de implementación. Una tarea posterior debe autorizar el acceso a WordPress según AGENTS.md. La configuración de publicación no anula el bloqueo de código.

## Instalación y prueba reproducible

```bash
python -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python -m unittest discover -s tests -v
.venv/bin/python tools/validate_content.py templates/content-manifest.example.yaml
```

La suite ejercita creación y optimización únicamente contra mocks. Las fixtures generan texto de laboratorio y PNGs de colores; no representan un artículo, portada hiperrealista o infografía editorial aprobada.

Crear insumos temporales ficticios (sin leer ni imprimir credenciales):

```bash
PYTHONPATH=tests .venv/bin/python - <<'PY'
from pathlib import Path
from tempfile import mkdtemp
import json
from editorial_fixtures import fixture
root = Path(mkdtemp(prefix='ie-mexico-dry-', dir='/tmp'))
topic, manifest, inventory, evidence = fixture(root)
for name, data in [('topics', {'topics': [topic]}), ('manifest', manifest),
                   ('inventory', inventory), ('evidence', evidence)]:
    (root / (name + '.json')).write_text(json.dumps(data, ensure_ascii=False))
print(root)
PY
```

Usar la ruta devuelta como `<directorio>`:

```bash
.venv/bin/python -m workflows.produccion.editorial_pipeline \
  --mode dry-run \
  --topics <directorio>/topics.json \
  --inventory <directorio>/inventory.json \
  --manifest <directorio>/manifest.json \
  --asset-root <directorio> \
  --offline-evidence <directorio>/evidence.json \
  --run-dir <directorio>/ejecucion-unica
```

Resultado esperado: `DRY_RUN_VALIDATED`, `post_id: null`, cero escrituras, Rank Math `no disponible`, publish bloqueado. Sin `--offline-evidence`, dry-run marca enlaces y funcionalidad no verificables y detiene la entrega. El ejemplo en `templates/article-manifest.example.yaml` es una plantilla incompleta que debe fallar los gates del pipeline; el validador histórico comprueba únicamente sus reglas básicas.

## Entradas y selección

- `config/editorial-policy.yaml` es la fuente de umbrales, mercado, dominios y restricciones automatizables. El bloqueo de publish es adicional e incondicional.
- `config/product-topics.example.yaml` define candidatos ficticios. Urgencia × impacto / esfuerzo ordena las oportunidades; no es una puntuación SEO ni volumen de búsqueda. Las señales y prioridades deben provenir de evidencia editorial real.
- `config/radar-sources.yaml` documenta la ingestión de inventario, demanda y fuentes. Los conectores se implementan como puertos de confianza; no hay scraping o llamadas a modelos implícitas en la CLI.
- El inventario requiere `complete: true`, `captured_at` ISO con zona horaria y `posts`. Debe contener publicados, borradores y planificados, incluyendo cuerpo completo, URL, intención específica, keywords y hashes de portadas conocidas. Completar paginación del export y comprobar cobertura antes de declarar `complete`. Es una certificación del operador, no una prueba de que WordPress esté vacío.
- Keyword normalizada, misma intención específica o similitud lexical alta favorecen optimización. Un solapamiento sin ID explícito termina en revisión; nunca selecciona silenciosamente un destino de escritura. Múltiples coincidencias también bloquean.
- `--target-post-id` es obligatorio para optimizar. El ID debe corresponder al tema seleccionado. Tanto dry-run como draft comprueban que el cambio propuesto sea exactamente el patch declarado del cuerpo inventariado.

Canibalización y duplicados se detectan mediante heurísticas conservadoras de intención, keywords y similitud normalizada del texto. No son una medición SERP ni una garantía semántica universal; la revisión de alcance del productor sigue siendo necesaria. La densidad se registra como detector de repetición excesiva, nunca se rellena contenido para alcanzar un mínimo artificial.

## Producción modular

`BundleProducer` consume una entrega preparada conforme a `config/content-schema.yaml`; la CLI utiliza este adaptador local. `AutonomousProducer` conecta cuatro callables de confianza:

```python
producer = AutonomousProducer(
    research=investigar_con_fuentes_y_serp,
    write=redactar_con_skills,
    enrich=preparar_herramienta_y_generar_imagenes,
    audit=auditar_voz_claims_seo_aeo_conversion,
)
```

Cada callback recibe un brief con el contenido completo de AGENTS.md, los siete `SKILL.md` canónicos y los recursos Markdown opcionales presentes en `references/`, descubiertos recursivamente, además de restricciones México. Las integraciones de LLM, SERP, imagegen y almacenamiento deben configurarse en esos puertos por infraestructura; no se inventan endpoints ni se almacenan credenciales. No se proporciona un generador real configurado con esta entrega. La validación y el acceso al CMS permanecen en el pipeline, fuera del productor.

La capa México resuelve las discrepancias de las skills: registro único y tuteo cuando corresponde al brief; nunca años en URL; no prometer nómina/IMSS/INFONAVIT/PTU como funciones de Alegra México; no usar emojis en encabezados. Aplicar la plantilla maestra a estructura, bloques y UTM. La puerta social de Marketing 7.0 requiere casos o datos verificables; no fabricar testimonios.

`skills/alegra-blog-ie/SKILL.md` es la fuente canónica monolítica completa de la distribución instalada. No se exigen recursos inexistentes ni se infieren dependencias obligatorias de rutas de otras distribuciones. La ausencia de `references/` o de cualquier recurso opcional no bloquea dry-run ni draft. Todos los `SKILL.md` de las siete skills y AGENTS.md siguen siendo obligatorios.

Si se añaden Markdown a `references/` en el futuro, el cargador los incorpora mediante `rglob('*.md')`, incluidas carpetas anidadas. El brief conserva su contenido completo y el reporte registra sus hashes y `optional_reference_files`; no crea archivos ni inventa referencias. Las pruebas utilizan copias exactas de los `SKILL.md` reales para verificar el flujo monolítico, y fixtures temporales solo para comprobar el descubrimiento recursivo.

Siguen pendientes los proveedores reales de `research`, `write`, `enrich` y `audit`, los conectores de inventario/GSC/SERP, la preparación y almacenamiento de medios y los adapters funcionales de herramientas interactivas. El lector Rank Math está implementado y verificado mediante GET del post 232587; las pruebas de escritura siguen utilizando mocks y no demuestran generación, auditoría o persistencia real en WordPress.

## Activos y evidencia

Cada entrega exige keywords, intención, H1 y propuestas SEO, URL México, HTML con estructura IE, AEO/FAQs visibles, fuentes, interlinks, CTA contextual con UTM y recurso relacionado funcional.

Las imágenes requieren archivo local decodificable, SHA-256 coincidente, URL activa, IDs reales de medios preparados previamente, alt, título, caption, descripción, prompt y evidencia de revisión. Se comprueban dimensiones 16:9 de portada y 1080×1080 de infografía, hashes distintos y no reutilización contra las portadas conocidas. El estilo hiperrealista y la narrativa necesitan revisión visual real; las dimensiones no prueban la calidad estética. El enriquecedor debe usar imagegen, el sistema visual y lockup México; registrar prompts/evidencia sin inventar IDs.

El pipeline no sube ni modifica medios. Antes de draft confirma que URL y alt de cada media ID existan en WordPress. Preparar esos activos requiere su propia autorización posterior. No modificar otro post para insertar interlinks entrantes.

`PublicProbe` comprueba destinos públicos HTTPS en allowlist, respuesta 200 con cuerpo y sin redirects. No envía WP_AUTH_HEADER. El smoke test funcional es separado:

- `download-sha256`: descarga un recurso y compara su hash con el archivo funcional previamente verificado.
- Calculadoras/herramientas/formularios: registrar un adapter de confianza con inputs y outputs esperados; debe probar el resultado real, no solo el HTTP 200.
- Adapter ausente, timeout o resultado inesperado bloquean draft.

Configurar adapters mediante la API Python del pipeline, no comandos/código provenientes del YAML. Revisar usabilidad, relevancia, fuentes, registro lingüístico, claims, texto exacto y logos de los activos en los callbacks; los campos `review_evidence` y `product_claims_review` son la trazabilidad de esa revisión. Los probes offline solo pueden utilizarse en dry-run y nunca certifican recursos reales.

## Escritura segura y Rank Math

`tools/wordpress_client.py` es el único transporte WordPress del flujo. El lector Rank Math lo reutiliza con un contrato que permite únicamente GET de la colección del plugin y del post objetivo. La URL de escritura se fija a IE México. WP_AUTH_HEADER se recibe solo por entorno, nunca por argumentos o archivos. No mostrar variables de entorno, excepciones externas o respuestas completas en logs. Las entregas y snapshots con credenciales detectadas se rechazan antes de persistir.

CREATE envía solo `title`, `slug`, `content`, `featured_media`; el cliente fuerza draft. OPTIMIZE envía solo `content`, mediante reemplazos exactos de texto dentro de bloques core/paragraph. No admite reemplazar HTML, atributos, shortcodes, bloques desconocidos ni reconstruir Gutenberg. Cambios de tablas, FAQs o embeds existentes necesitan un adaptador estructural revisado; por ahora se bloquean. Los campos protegidos se comparan antes/después y se conserva snapshot para recuperación.

FAQs nuevas usan un único bloque nativo FAQ by Rank Math; preguntas y respuestas deben coincidir con atributos y contenido visible. Nunca insertar JSON-LD, scripts o `rank_math_schema_*`. El productor debe verificar compatibilidad con la versión instalada del bloque; no inventar IDs reales del CMS.

Focus keyword, metatítulo y metadescripción son propuestas obligatorias. El flujo no envía `meta`. La aprobación humana posterior para escribirlos proviene de `skills/alegra-blog-ie/SKILL.md`, P0.A.5.1; no bloquea preparar o guardar el cuerpo del borrador. No existe una ruta para activar escrituras de metadata mediante un booleano del manifiesto.

El objetivo Rank Math se exige ≥76. `pipeline.rank_math_reader` configura explícitamente la fuente `rankmath/v1/links/posts`, el campo `seo_score` y los límites de paginación. Después de guardar un borrador, el lector busca usando el título como pista, pagina y acepta únicamente una fila con el ID exacto. No obtiene el score desde `post.meta`, no lo calcula ni lo actualiza. El [contrato del lector](rankmath-reader.md) describe búsqueda, validación y evidencia.

El reporte conserva `rank_math_score`, `rank_math` (endpoint, post_id, queried_at, campos opcionales y consultas) y `rank_math_publish_ready`. Sin coincidencia, score entero válido o lectura exitosa, registra `no disponible`; esto no bloquea guardar draft. La condición necesaria de publicación exige un score entero >75 y al menos el objetivo configurado, pero no autoriza publicar: el bloqueo global permanece incondicional. Dry-run no consulta Rank Math ni requiere credenciales. El score almacenado no prueba que se haya recalculado después de modificar contenido.

## Reportes y recuperación

Cada `--run-dir` debe ser nuevo: actúa como clave idempotente y no puede reutilizarse. Guardar los diarios fuera de Git, con permisos restrictivos, retención y backup administrados.

- `brief.json`: decisión, alcance y restricciones.
- `manifest.json`: entrega completa, evidencia y activos.
- `report.json`: post ID (null si no se creó), todos los checks, severidad, skill hashes, estado, número de intentos, score real o no disponible y elementos no verificables.
- `before.json`: snapshot de campos protegidos y content.raw en optimizaciones.

| Estado | Recuperación |
|---|---|
| `STOPPED_BEFORE_WRITE` | Cero escrituras. Resolver validaciones/contexto, renovar inventario y preparar una nueva ejecución. |
| `DRY_RUN_VALIDATED` | Solo simulación; los destinos no se verificaron en vivo. |
| `WRITE_STARTED` / `WRITE_OUTCOME_UNKNOWN` | Puede existir un borrador aunque falte ID. Nunca reintentar create automáticamente. Buscarlo con una tarea de reconciliación autorizada, por slug y hash de contenido; registrar su ID antes de continuar. |
| `WRITTEN_PENDING_VERIFICATION` | ID durable disponible. Releer ese mismo post y completar postflight; no crear otro. |
| `FAIL_REGRESSION` | Detener nuevas escrituras. Comparar snapshot y cambios; restaurar mediante revisión/backup autorizado, nunca de memoria. |
| `DRAFT_SAVED_PREVIEW_REQUIRED` | Borrador persistido; revisar preview privado, render y schema en WordPress antes de considerarlo listo. No es PASS de salida pública ni permiso de publicar. |

El diario se guarda con reemplazo atómico y fsync antes de la mutación. Un fallo de guardado previo impide la llamada; un fallo posterior o timeout requiere reconciliación. No borrar diarios para eludir el bloqueo de reintentos.

Las posiciones propias y de tres competidores, head/schema y render público se declaran no verificables si no hay captura real. Una revisión futura de ranking debe abrir los tres competidores, separar SERP de on-page y registrar procedencia/lectura de brecha. No calcular puntuaciones con evidencia inexistente.

## Inventario WordPress y radar real

La [fase de inventario y radar](inventario-radar.md) obtiene metadatos paginados de los cuatro estados y Rank Math por lotes, con salidas privadas locales. El inventario WordPress de esta fase está integrado; GSC/SERP y los proveedores de producción siguen pendientes. La cola de Producto es editable y empieza vacía. No se consultan fuentes normativas externas en esta fase.

El snapshot nuevo evita cuerpos y no satisface automáticamente el contrato del inventario histórico de producción que compara texto completo. Un fallo de completitud bloquea el radar. Las recomendaciones son new_article u optimize con un ID obligatorio, razones y evidencia; no autorizan mutaciones sobre el CMS.
