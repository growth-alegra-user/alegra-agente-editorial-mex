# Orquestador IE — cómo corre y qué interruptores tiene

El motor vive aquí. La raíz del repositorio (`workflows/`, `tools/`, `tests/`, `config/*.yaml`) es el
motor anterior en Python y **no participa del ciclo**: se conserva como documentación.

```
node scripts/ciclo.ts --market=<mx|pa|ve>     # una corrida = un trabajo
```

## Estado final del artículo: borrador por defecto

Una pieza **nueva** queda en **borrador** salvo que se pida lo contrario. No es una bandera de línea
de comandos: lo decide el semáforo del propio artículo.

| `EDITORIAL_AUTOPUBLICAR_HASTA` | Qué publica |
|---|---|
| `NUNCA` (defecto) | nada: todo queda en borrador |
| `VERDE` | solo lo impecable (críticos completos, sin avisos, fuentes verificadas) |
| `AMARILLO` | también lo que trae fallos menores |
| `ROJO` | todo lo que pase las compuertas críticas |

Para volver a publicar solo cuando esté impecable: `EDITORIAL_AUTOPUBLICAR_HASTA=VERDE`.

Una **intervención** (URL ya publicada) no se archiva: lo que cambia es su contenido, no su estado.
La única excepción son las URLs rojas (una entrada que da 404 y Google sigue indexando), que se
republican en su mismo slug.

El aviso de Chat dice siempre el estado real leído de WordPress y, cuando queda en borrador, **por qué**.

## Compuertas de verdad

`EDITORIAL_AFIRMACIONES` controla la única compuerta que no mide forma:

| Valor | Comportamiento |
|---|---|
| `1` (defecto) | lee las fuentes enlazadas, compara cifras y términos, y lo cuenta en el aviso |
| `bloquea` | además impide publicar cuando la fuente **se pudo leer** y no contiene la cifra o los términos |
| `0` | no comprueba |

Un 403, un PDF o un tiempo agotado **no** bloquean: quedan como «pendiente» (no se puede demostrar que
la frase sea falsa). Solo bloquea lo demostrable.

## Ritmo de trabajo

| Variable | Defecto | Qué controla |
|---|---|---|
| `EDITORIAL_COOLDOWN_DIAS` | 15 | días antes de volver a tocar la misma URL |
| `EDITORIAL_MADURACION_DIAS` | 21 | días antes de juzgar una página editada |
| `EDITORIAL_TOKENS_DIA` | 120000 | techo de gasto por mercado y día |
| `EDITORIAL_LANE` | `ambos` | `creador`, `optimizador` o `ambos` (dos procesos) |
| `EDITORIAL_RAZONAMIENTO` | `low` | `none` abarata la redacción (medir antes de dejarlo) |
| `EDITORIAL_RAZONAMIENTO_REPARACION` | `low` | razonamiento de la reparación por secciones; `none` la abarata más |
| `EDITORIAL_REPARACION_INTENTOS` | 3 | intentos de reparación antes de darse por vencido |

## Reparación: solo lo que falta, no el artículo otra vez

Cuando el artículo no pasa una compuerta, el segundo y tercer intento **no reescriben el artículo**:
piden únicamente las secciones que faltan (`repararSecciones`, techo 8.000 tokens) y las anexan con
`mezclarSecciones`. Si eso no añade nada —o si lo que falla es la forma y no el contenido— se cae al
camino anterior (artículo completo). Con tres intentos de artículo completo se pagaba la pieza cuatro
veces (≈60.000 tokens); por secciones baja a la tercera parte.

## Postflight de la URL: lo que ve el lector

Después de publicar, el ciclo **abre la URL pública** como un visitante (`verificarPaginaPublicada`) y
compara con lo que cree haber publicado: HTTP, `<title>`, meta descripción, canonical, `noindex` y
`<h1>`. El postflight de la API dice «quedó guardado»; esto dice «esto es lo que ve el lector». Si algo
no cuadra, el aviso lo dice con la lista de diferencias. No se ejecuta cuando la pieza queda en
borrador (una URL de borrador no es pública).

Para mirar una URL a mano:

```
node scripts/sonda-postflight.ts --url=https://blog.alegra.com/mexico/<slug>/
```

## ¿En qué se gasta el modelo?

Cada llamada queda apuntada en `data/estado/gasto.log` con su fase (brief, artículo, reparación,
radar, títulos, herramienta, sección, ficha, respuesta, formato):

```
npm run gasto              # últimos 7 días
npm run gasto -- --dias=30
npm run gasto -- --json
```

Sin este registro cualquier recorte es una suposición: la auditoría del 30-11 tuvo que estimar el
gasto leyendo el código.

Search Console se descarga una vez al día y se reutiliza (`data/cache/gsc`, 12 h), porque el carril
`ambos` corre la detección en dos procesos y el informe no cambia entre ellos.
`EDITORIAL_GSC_SIN_CACHE=1` fuerza una descarga nueva.

## Vigía (el que avisa cuando algo NO corrió)

```
node scripts/vigia.ts            # solo imprime si hay problema
node scripts/vigia.ts --todo     # imprime el estado aunque esté bien
node scripts/vigia.ts --send     # además lo manda al canal
```

No usa modelo. Revisa: corridas fallidas en 26 h, corrida colgada, «corrió y no dejó nada» (3 h de
margen), días sin pieza y radar sin titulares. Programarlo **después** de las corridas (09:00 y 11:00
hora del operador) y antes de la primera del día siguiente.

## Diagnóstico sin gastar tokens

```
node scripts/diagnostico-seleccion.ts --market=<m> --top=15
```

Usa la misma Search Console y las mismas funciones que el ciclo (incluido el enfriamiento real), no
llama al modelo y no escribe nada.
