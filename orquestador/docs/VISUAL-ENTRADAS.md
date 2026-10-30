# Visual de las entradas IE

Cómo se **ven** los artículos de Inteligencia Empresarial. Este documento cubre la
forma; las reglas editoriales y de SEO están en
[`ESTANDAR-ARTICULO.md`](ESTANDAR-ARTICULO.md).

> **Catálogo vivo:** [`visual/catalogo.html`](visual/catalogo.html) muestra cada
> componente ya renderizado. No es una copia: se genera desde
> `src/drafts/html.ts` con `node scripts/catalogo-visual.ts`, así que si el código
> cambia, el catálogo cambia con él y no puede desincronizarse.

## Paleta

| Color | Hex | Uso |
|---|---|---|
| Azul marca | `#18283F` | títulos, encabezados de caja, fondo del lead magnet |
| Aqua | `#06ecd0` | etiquetas, borde izquierdo del #TipAlegra |
| Verde | `#B0EE44` | botón principal, borde de la nota oficial |
| Borde | `#dfe9ea` | contorno de tarjetas, tablas y bloques |
| Texto | `#2b3b48` | cuerpo del artículo |
| Fondo tip | `#eefaf6` | caja del #TipAlegra |
| Fondo nota | `#f7fdef` | caja de la nota oficial |

Una sola regla que engloba a las demás: **el verde es acento, no fondo**. Si una
pantalla tiene dos bloques verdes grandes, ya no parece Alegra.

## Tipografía

- Títulos y encabezados: **Lexend** (600 / 800).
- Cuerpo, listas y tablas: **Inter** (400 / 600 / 800).
- Tamaños: H1 30-34 px · H2 22-24 px · H3 18-19 px · cuerpo 15-16 px.
- Interlineado del cuerpo entre 1,65 y 1,7. Nunca 1,2: el texto se lee, no se
  hojea.
- Sin negritas dentro de párrafos largos: se usa la caja, no la negrita, para
  destacar.

## Inventario de componentes

Cada componente vive en una función de `src/drafts/html.ts`. El nombre entre
paréntesis es el que recibe el generador.

| Componente (`tipo`) | Cuándo se usa | Regla técnica |
|---|---|---|
| **Ficha de datos** (`ficha`) | **Siempre, tras la intro y antes del primer H2** | bloque `.ie-num`, cabecera azul, etiqueta aqua, 2-4 cifras |
| Dato clave (`cards`) | Opcional, cuando la ficha no alcanza | 2-4 tarjetas con cifras citables |
| Pasos (`steps`) | Procesos | `inline-block`, nunca `grid`: WordPress lo colapsa |
| Tabla (`table`) | Comparación real de datos | `figure` con `overflow-x:auto` |
| Nota oficial (`nota`) | Temas fiscales o legales | borde verde + enlace a la fuente |
| Interlink (`interlink`) | Siempre | caja azul, ancla descriptiva, mismo mercado |
| #TipAlegra (`tip`) | Solo si el producto resuelve | 🚀 y función real, sin promesas |
| En resumen (`resumen`) | Siempre, al cierre | 👓 4-6 viñetas |
| Lead magnet (`leadmagnet`) | Siempre | ✅ + botón verde, a un activo que responda 200 |
| CTA suelto (`cta`) | Cierre intermedio | No se combina con el bloque de lead magnet |

## Orden del cuerpo

```
H1 → intro (2 párrafos) → dato clave → H2/H3 intercalados → pasos → tabla
→ nota oficial → interlink → #TipAlegra → FAQ → En resumen → lead magnet → fuentes
```

**«En resumen» cierra la lectura, no la abre.** Nunca va a mitad del texto: es el
error visual más repetido y el que más rompe la lectura.

## Reglas de composición

1. **Máximo 3 componentes de cuerpo** por artículo (dato clave, pasos, tabla, nota,
   tip, interlink). «En resumen», lead magnet y fuentes no cuentan.
2. Un H3 en al menos tres secciones distintas. H3 solo en el FAQ = artículo
   incompleto.
3. Cero imágenes decorativas. La pieza visual propia es la **infografía**
   1080×1080, que se integra como `figure` con `alt` descriptivo.
4. Sin tablas de maquetación: si no compara datos, no es tabla.
5. Ningún componente se queda sin contenido real. Una caja vacía se elimina.

## La infografía

- 1080×1080 px, PNG.
- Se genera con Chrome headless desde HTML, nunca con un modelo de imágenes: en
  una pieza fiscal una cifra mal renderizada es un error grave.
- Estructura: título a dos líneas, 4 tarjetas, franja de tres pasos, pie con la
  fuente.
- Mismo código que el resto: `src/jobs/infographic.ts`.

## Cómo se mantiene

```bash
node scripts/catalogo-visual.ts   # regenera docs/visual/catalogo.html
```

Si se añade un componente nuevo, se añade también a la lista `bloques` del
script. Si no está en el catálogo, no existe para quien redacte.
