# Agente editorial de Inteligencia Empresarial México

Base mantenible para automatizar la investigación, creación, validación, optimización y medición de contenidos del blog de Inteligencia Empresarial México de Alegra.

La publicación en WordPress permanece bloqueada. El cliente incluido permite consultas seguras y gestión controlada de borradores, pero nunca publica contenido.

## Arquitectura

- `skills/`: capacidades reutilizables del agente.
- `workflows/radar/`: detección y priorización de oportunidades editoriales.
- `workflows/produccion/`: investigación, redacción y enriquecimiento visual.
- `workflows/wordpress/`: integración futura con WordPress; inicialmente solo documentación.
- `workflows/analitica/`: medición y retroalimentación del contenido.
- `workflows/reportes/`: resúmenes operativos y editoriales.
- `templates/`: contratos y plantillas de entrada.
- `tools/`: utilidades de validación y automatización.
- `tests/`: pruebas automatizadas.
- `config/`: política editorial y ejemplos de configuración segura.

## Catálogo de skills editoriales

- `alegra-base`: contexto y criterios base de la marca Alegra.
- `alegra-blog-ie`: lineamientos para contenidos del blog de Inteligencia Empresarial.
- `ie-estrategia-editorial`: estrategia, monitoreo y criterios SEO/AEO de IE.
- `ie-mexico-prompt-maestro`: guía maestra para la producción editorial de IE México.
- `on-page-seo-auditor`: auditoría SEO on-page y evaluación de calidad y E-E-A-T.
- `alegra-infografias-mx`: sistema visual y referencias para infografías de México.
- `marketing70-conversion`: criterios de conversión aplicados al contenido editorial.

Cada paquete conserva su `SKILL.md` y, cuando corresponde, sus referencias, metadatos y recursos dentro de `skills/<nombre>/`.

## Flujo de trabajo

1. Radar identifica una oportunidad y define keywords principal y secundarias.
2. Producción crea un manifiesto basado en `templates/content-manifest.example.yaml`.
3. El contenido incorpora una herramienta o lead magnet, portada hiperrealista 16:9 e infografía narrativa.
4. El validador comprueba URL, recursos, piezas visuales y posibles secretos.
5. Solo después de superar las validaciones críticas podrá habilitarse una integración de publicación.
6. Analítica mide resultados y reportes comunica hallazgos.

## Configuración segura

Requiere Python 3.10 o superior. Crea un entorno virtual fuera del control de versiones e instala las dependencias:

```bash
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
```

Copia `.env.example` a `.env` únicamente en tu máquina y completa los valores mediante un gestor de secretos. `.env` está ignorado por Git. Nunca guardes tokens, contraseñas ni credenciales reales en archivos versionados.

Los dominios permitidos se documentan en `config/domains.example.json`. Sustituye los dominios de ejemplo solo cuando exista una integración autorizada.

### Cliente de WordPress México

Configura la cabecera completa de autorización exclusivamente en la variable de entorno `WP_AUTH_HEADER`. No se admiten credenciales por argumentos ni archivos. La URL predeterminada es `https://blog.alegra.com/mexico`, el timeout es de 30 segundos y la publicación está deshabilitada por diseño.

```bash
python tools/wordpress_client.py whoami
python tools/wordpress_client.py get-post 123
python tools/wordpress_client.py --dry-run create-draft '{"title":"Ejemplo","content":"Contenido"}'
python tools/wordpress_client.py --dry-run update-draft 123 '{"title":"Título actualizado"}'
python tools/wordpress_client.py --dry-run upload-media portada.png
```

Usa siempre `--dry-run` al comprobar operaciones de escritura. `update-draft` consulta el estado actual y rechaza entradas que no sean borradores; `create-draft` fuerza `status=draft` incluso si el JSON solicita otro estado. `publish` siempre devuelve un error local y no llama a WordPress.

## Validación

```bash
python -m unittest discover -s tests -v
python tools/validate_content.py templates/content-manifest.example.yaml
```

El segundo comando también analiza el repositorio en busca de formatos conocidos de secretos. Devuelve un código distinto de cero si una validación crítica falla.

## Pipeline modular seguro

El flujo ejecutable y su contrato completo se documentan en [operación y recuperación editorial](docs/operacion-editorial.md). La CLI usa entregas locales, dry-run offline por defecto y publicación bloqueada. La API Python permite conectar investigación, redacción, activos y auditoría autónomos mediante proveedores de confianza. Ninguna fixture genera un artículo real.

```bash
python -m workflows.produccion.editorial_pipeline --help
```

Los diarios conservan post ID, manifiesto, hashes de skills y todas las validaciones. Cada `SKILL.md` instalado es la fuente canónica completa; los Markdown presentes en `references/` se cargan recursivamente como recursos opcionales, sin exigir archivos no distribuidos. El [lector Rank Math](docs/rankmath-reader.md) consulta la ruta real `rankmath/v1/links/posts`, verifica el ID exacto y registra `seo_score`, endpoint y fecha. Draft admite `no disponible`; publish sigue bloqueado. Las propuestas SEO no se escriben en Rank Math. Los proveedores reales de producción siguen pendientes; las pruebas con mocks no acreditan integraciones terminadas.

## Radar de GSC y GA4

El [flujo de analítica](workflows/analitica/README.md) descubre la propiedad GA4
accesible para México y combina sus métricas con GSC y el inventario WordPress.
Solo ejecuta lecturas y nunca acepta un ID GA4 configurado manualmente.

El [motor diario](docs/priorizacion-diaria.md) transforma esas señales, Rank Math
y las prioridades de Producto en exactamente una recomendación editorial. Opera
en dry-run, aplica la política operativa 50/30/20, genera JSON y Markdown
privados y nunca escribe en WordPress. La política registra los cuatro anexos
históricos por nombre, función y checksum; cualquier canibalización necesita
owner y tratamiento explícitos.

El [generador del paquete diario](docs/paquete-editorial-diario.md) convierte esa
decisión en artículo Gutenberg, briefs, recursos y propuestas SEO validadas, sin
crear entradas, escribir Rank Math ni generar imágenes.

El cierre del flujo puede emitir [notificaciones operativas seguras en Google Chat](docs/notificaciones-google-chat.md)
mediante `GCHAT_WEBHOOK_URL`. Los avisos son idempotentes, posteriores al reporte
editorial y no pueden publicar, revertir ni modificar borradores.

## Inventario real y radar base México

El [inventario y radar](docs/inventario-radar.md) consulta únicamente metadatos de publicados, borradores, pendientes y programados mediante GET paginado, y los enriquece con la colección real de Rank Math. Un inventario incompleto bloquea las recomendaciones. Las similitudes se reportan como señales para revisión, sin declarar canibalización definitiva.

```bash
python -m workflows.radar.inventory_radar
```

La cola editable `config/product-topics.yaml` empieza vacía. Las fuentes oficiales están configuradas sin scraping. Snapshot, reporte y recomendaciones permanecen en `artifacts/`, ignorado por Git; la consola muestra solo totales por estado. Este flujo no modifica WordPress y no habilita publish.
