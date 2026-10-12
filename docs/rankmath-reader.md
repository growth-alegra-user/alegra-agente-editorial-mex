# Lector Rank Math IE México

`tools/rankmath_reader.py` consulta únicamente mediante GET, reutilizando el transporte y la autenticación por entorno de `tools/wordpress_client.py`. La fuente y el campo se fijan a la integración verificada:

```yaml
pipeline:
  rank_math_reader:
    endpoint: rankmath/v1/links/posts
    score_field: seo_score
    per_page: 100
    max_pages: 100
```

No existe escritura de puntuaciones o metadata en el lector. El transporte rechaza métodos distintos de GET y rutas ajenas a la colección de Rank Math o al post objetivo. No sigue redirects. Las credenciales no se aceptan como argumentos ni se guardan en configuración o reportes.

## Búsqueda y validación

`RankMathReader.read(post_id, search=None)` acepta un ID entero positivo. El título recibido mediante `search` es solo una pista; si falta, intenta obtenerlo con GET del post en context=edit. Un fallo de ese GET permite intentar la colección directamente.

La consulta del plugin utiliza `post_id`, `page`, `per_page` y, cuando existe pista, `search`. No confía en que el servidor aplique el filtro `post_id`: verifica cada fila. Si la búsqueda no encuentra el ID, recorre la colección sin búsqueda. Cada fase respeta `max_pages`. Usa `pages` cuando está disponible; en su ausencia termina en una página corta o vacía. Detecta páginas repetidas para evitar bucles.

Solo acepta una fila cuyo `post_id` sea el entero objetivo o su representación decimal. No acepta booleanos ni IDs numéricos en coma flotante. Una fila de otro post nunca proporciona una puntuación sustituta. Múltiples coincidencias en una misma página se consideran ambiguas.

`seo_score` debe ser un entero JSON de 0 a 100. Strings, floats, booleanos, valores fuera de rango o ausencia devuelven `no disponible`; no se convierten, calculan ni estiman. `focus_keyword` se devuelve cuando es string seguro; `is_noindex`, cuando es booleano, preservando tanto true como false. La ausencia de esos campos devuelve null.

## Resultado y errores

El resultado incluye `endpoint`, `post_id`, `queried_at` ISO UTC, `seo_score`, `focus_keyword`, `is_noindex`, `reason` y `queries`. Cada consulta registra endpoint, ID, fecha, página y si utilizó búsqueda; nunca guarda la búsqueda, respuestas completas, headers o cookies.

Los motivos son etiquetas locales: `matched`, `not_found`, `invalid_score`, `invalid_response`, `ambiguous_match`, `pagination_limit`, `unsafe_search` y `read_failed`. No se propagan mensajes de excepciones HTTP que pudieran contener credenciales. Un ID/configuración inválidos o falta de autenticación al construir el lector producen errores locales seguros. El pipeline captura esos fallos y permite guardar draft con score no disponible.

## Integración editorial

El pipeline consulta Rank Math después de verificar la persistencia del borrador y guarda la evidencia en `report.json`. No consulta el lector en dry-run, ni cuando publish se rechaza. El score real no procede del manifiesto ni de `post.meta`.

`rank_math_publish_ready` solo indica que el score entero supera 75 y satisface el objetivo configurado. No habilita publicación ni sustituye otras validaciones. Publish permanece bloqueado por código. Un score válido puede estar almacenado desde una revisión anterior: el lector no demuestra frescura, no fuerza recálculo y no garantiza que el contenido recién cambiado supere el objetivo.

Los proveedores de investigación, redacción, imágenes, herramientas y auditoría siguen pendientes según la documentación de operación. Esta integración acredita lectura real; no acredita publicación o escritura real de borradores.

## Verificación

La suite automatizada utiliza sesiones HTTP y CMS simulados para comprobar coincidencias, paginación, scores inválidos, campos opcionales, errores sin credenciales, dry-run sin red y borradores con puntuación no disponible.

Prueba real realizada el 12 de octubre de 2026, a las 10:54:26 de Ciudad de México (16:54:26 UTC), para el post 232587:

- GET `https://blog.alegra.com/mexico/wp-json/wp/v2/posts/232587?context=edit`: HTTP 200, título utilizado solo en memoria como pista.
- GET `https://blog.alegra.com/mexico/wp-json/rankmath/v1/links/posts`: HTTP 200; búsqueda y paginación configuradas, coincidencia exacta del ID, score entero válido de 0 a 100; focus_keyword e is_noindex disponibles.

No se muestra el valor del score. Se realizaron exclusivamente dos GET; cero escrituras en WordPress. No se verificó que la puntuación fuera recalculada recientemente.
