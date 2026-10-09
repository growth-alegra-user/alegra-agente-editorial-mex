# Instrucciones para agentes

Este proyecto automatiza la creación y optimización de contenidos para el blog de Inteligencia Empresarial México de Alegra.

## Reglas editoriales obligatorias

- Nunca incluyas años en las URL.
- Cada contenido debe incorporar una herramienta, calculadora, plantilla, descargable o lead magnet relevante.
- Cada artículo debe incluir una portada hiperrealista en formato 16:9 y una infografía narrativa.
- Aplica SEO y AEO de forma natural, con una keyword principal y keywords secundarias explícitas.
- Busca una puntuación de Rank Math superior a 75 sin sobreoptimización ni relleno de keywords.
- Nunca publiques contenido si falla una validación crítica.
- Nunca guardes credenciales, tokens ni contraseñas en Git.

## Límites operativos

- Trata `config/editorial-policy.yaml` como la fuente de reglas automatizables.
- Utiliza, según corresponda a la tarea de producción editorial de IE México, las skills instaladas en `skills/`: `alegra-base`, `alegra-blog-ie`, `ie-estrategia-editorial`, `ie-mexico-prompt-maestro`, `on-page-seo-auditor`, `alegra-infografias-mx` y `marketing70-conversion`.
- Lee el `SKILL.md` de cada skill aplicable y sus recursos referenciados antes de usarla; combina sus indicaciones sin contradecir estas reglas raíz ni el alcance solicitado por el usuario.
- Ejecuta las pruebas y `tools/validate_content.py` antes de proponer una publicación.
- Usa variables de entorno o un gestor de secretos para integraciones externas.
- No accedas a WordPress ni publiques salvo que una tarea posterior lo autorice de forma explícita y exista configuración segura.
