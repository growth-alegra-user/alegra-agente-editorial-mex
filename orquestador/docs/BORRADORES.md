# Borradores de contenido

## Qué produce

Un artículo HTML completo, listo para pegar o subir como borrador, con la línea
visual del blog y la estructura SEO/AEO validada por código.

```
data/borradores/<mercado>-<slug>.html   ← el artículo
data/borradores/<mercado>-<slug>.json   ← metadatos, contenido y validación
```

## Uso

```bash
# La alerta principal del último reporte
npm run borrador -- --market=mx

# Una URL concreta, con fuente oficial para la nota fiscal
npm run borrador -- --market=mx \
  --url=https://blog.alegra.com/mexico/constancia-de-situacion-fiscal/ \
  --fuente=https://www.sat.gob.mx/consultas/identificacion \
  --fuente-titulo="SAT — Consultas de identificación"
```

Si existe un brief aprobado en `data/briefs/`, se usa como base del ángulo.
Si no existe, se escribe solo con la evidencia del reporte.

## Componentes (fuente: `html-blocks.md` de la skill de Panamá)

| Componente | Uso |
|---|---|
| `cards` | decisiones o comparaciones, 2-4 tarjetas |
| `steps` | procesos numerados con círculo aqua |
| `table` | comparación real de datos |
| `nota` | requisito o plazo con enlace a fuente oficial |
| `interlink` | enlace interno visual, ancla descriptiva |
| `tip` | `#TipAlegra`: dolor + función real + resultado |
| `cta` | botón de descarga o herramienta |
| `resumen` | cierre «En resumen» |

Paleta: `#18283F` (azul), `#06ecd0` (aqua), `#B0EE44` (verde), `#dfe9ea` (borde),
`#2b3b48` (texto). HTML semántico (`section`, `article`, `ol`, `aside`, `figure`),
2-3 columnas en escritorio y 1 en móvil.

Regla: **1 a 3 componentes de cuerpo** por artículo. «En resumen» no cuenta:
es el cierre del sistema, no compite con los componentes de lectura.

## La puerta: 17 comprobaciones deterministas

Ninguna la decide el modelo. Si el borrador no pasa, no se guarda.

- title 45-65 caracteres · meta 130-165 · slug en minúsculas sin acentos
- keyword principal en title, meta, H1, primeros 150 caracteres y al menos un H2
- cada keyword secundaria aparece literalmente en el cuerpo
- exactamente 1 H1 · al menos 3 H2 · H3 nunca antes del primer H2
- ningún H2 vacío, duplicado ni con más de 12 palabras
- un solo bloque de preguntas frecuentes
- 1-4 enlaces internos del mismo mercado · anclas descriptivas
- 800 palabras mínimo · 1-3 componentes · imágenes con alt
- aviso si la densidad de la keyword pasa de 3 %

## Corrección automática

Hasta 3 intentos. Cada intento recibe la lista concreta de errores **y** cómo
resolverlos (usar o quitar la keyword, quitar el componente sobrante, añadir el
interlink). Si a la tercera no pasa, se aborta y se devuelven los errores: no se
genera un artículo a medias.

## Defectos encontrados al construirlo

1. **Contar componentes por elemento interno**: cada paso numerado sumaba uno.
   Se pasó a marcadores de contenedor.
2. **Preguntas frecuentes duplicadas**: el modelo escribía su sección y el
   sistema añadía la suya. Ahora es error si hay más de un bloque.
3. **Interlink opcional**: el modelo lo tiraba al recortar a 3 componentes, y
   el artículo se quedaba sin enlaces internos. Ahora es obligatorio.
4. **Tildes eliminadas**: escribía «situacion» en los H2 para forzar la keyword.
   Corregido en el contrato: la keyword cuenta igual con tilde.

## Lo que todavía no hace

**No escribe en WordPress.** El guardia sigue bloqueando cualquier mutación. Para
crear el borrador en el blog y devolverte su URL de edición hace falta la
excepción estrecha descrita en `docs/APROBACION.md`: crear con `status=draft`,
nunca publicar, nunca tocar artículos existentes.
