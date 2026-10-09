# Agente editorial de Inteligencia Empresarial México

Base mantenible para automatizar la investigación, creación, validación, optimización y medición de contenidos del blog de Inteligencia Empresarial México de Alegra.

Esta etapa no publica contenido ni se conecta a WordPress. La publicación futura deberá permanecer bloqueada mientras falle cualquier validación crítica.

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

## Validación

```bash
python -m unittest discover -s tests -v
python tools/validate_content.py templates/content-manifest.example.yaml
```

El segundo comando también analiza el repositorio en busca de formatos conocidos de secretos. Devuelve un código distinto de cero si una validación crítica falla.
