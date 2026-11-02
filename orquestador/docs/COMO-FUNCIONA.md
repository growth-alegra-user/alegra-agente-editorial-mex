# Cómo funciona el agente editorial

Documento de referencia: qué hace, cómo decide y qué produce cada día.
Mercados activos: **México, Panamá y Venezuela**.

## 1. Qué se arregló para que funcionara

| Problema | Causa | Arreglo |
|---|---|---|
| No avisaba nada | El ciclo terminaba en silencio | Aviso al chat con resultado, enlace y tokens |
| Se colgaba en el artículo | La llamada al modelo no tenía límite | Timeout de 8 min + señales de vida cada 20 s |
| El artículo se cortaba | El modelo razona y se comía el techo de tokens | Techo de 24.000 y diagnóstico real del fallo |
| Los tres mercados veían los mismos datos | El conector descartaba el país de Search Console | Se guarda `country` y se filtra por mercado |
| Dos títulos en la entrada | El contenido llevaba H1 y el tema imprime el título | El H1 se quita de la copia publicada |
| Portada con letras | La portada era una pieza tipográfica | Foto generada con `alegra-image`, sin texto ni logos |
| Imagen rota en el cuerpo | Ruta relativa `portada.png` dentro del contenido | La foto va solo a la biblioteca, como destacada |
| Rank Math vacío | La ruta de WordPress ignora esos campos | `/rankmath/v1/updateMeta` |
| Todo caía en «Artículos» | Nunca se enviaba categoría | Categoría real según tema, más etiquetas |
| Artículo incompleto publicado | El validador no cubría forma ni integridad | Completitud por forma y revisión de HTML antes de publicar |

## 2. Cómo decide (de dónde sale el tema del día)

**Paso 1 · Detección.** Lee los últimos 28 días de Search Console del mercado
(consulta × país) y se queda con consultas de ese país, con al menos 500
impresiones y sin la marca Alegra.

**Paso 2 · Cobertura.** Antes de proponer algo, comprueba si el blog ya
responde: solapamiento del slug y del título con el inventario, y posición de la
URL del mercado en el SERP. El veredicto es conservador: ante la duda,
`PARCIAL`.

**Paso 3 · Decisión.** Solo tres resultados posibles:

- **INTERVENIR** — existe una entrada que ya responde y rinde por debajo de su
  potencial. Se reescribe esa misma URL.
- **CREAR** — hay hueco real (sin cobertura y con volumen verificado). Entrada
  nueva con slug long tail.
- **DESCARTAR / NECESITA_DATOS** — sin volumen o sin datos suficientes. No se
  escribe nada.

Se descarta lo que ya se trabajó: el identificador del trabajo se normaliza sin
tildes, así que «constancia de situacion fiscal» y «constancia de situación
fiscal» son el mismo tema y no se repiten.

**Paso 4 · Mezcla editorial.** Cada oportunidad se clasifica en TOFU, MOFU o
BOFU y se agrupa en cubos: tofu 40 %, mofu 40 %, lead magnet 20 %. La casilla
que va corta recibe un empujón de prioridad, nunca un veto.

**Paso 5 · Fuente oficial.** Solo cita portales del catálogo del país. Si
ninguno responde, el mercado puede seguir con `con-aviso` (Venezuela, porque
SENIAT bloquea), y entonces el texto no puede llevar cifras exactas.

## 3. Cómo se escribe y se valida

1. **Brief**: intención, temporalidad, causas con evidencia y estructura.
2. **Artículo**: JSON con título, H1, ficha de datos, secciones, FAQ y
   componentes. Hasta dos intentos con corrección explícita.
3. **Validación** (un programa, no el modelo):
   - keyword en título, meta descripción, H1 y primera frase del cuerpo
   - secundarias usadas de verdad
   - forma: satélite 5 H2 / 3 FAQ / 2 enlaces / 2 tarjetas; pilar 7/5/3/3
   - sin promesas de descargables inexistentes
   - ficha de datos antes del primer H2
   - HTML íntegro: etiquetas balanceadas, nada cortado, sin `null`
4. **Arte**: foto de portada (1200×630 de composición), infografía 1080×1080.

## 4. Qué produce cada corrida

- Entrada en WordPress con foto destacada, categoría, etiquetas y Rank Math
  (meta título, meta descripción, keyword foco).
- Propuesta en `data/propuestas/<mercado>-<slug>/` con artículo, brief,
  infografía y ficha del cambio.
- Copia de respaldo del HTML anterior cuando es una optimización.
- Aviso al chat con tema, palabras, validación, tokens y enlace.

**Regla intocable:** en una optimización nunca se envía el slug. Si WordPress
devolviera otro, la publicación se marca fallida con alerta.

**Imagen de portada:** solo el contenido nuevo recibe foto. En una optimización
se conserva la que ya tiene.

## 5. Calendario editorial

Una corrida por mercado y día, escalonadas media hora:

| Tarea | Hora UTC | México | Panamá | Venezuela |
|---|---|---|---|---|
| `ciclo-mx` | 12:15 | 06:15 | 07:15 | 08:15 |
| `ciclo-pa` | 12:45 | 06:45 | 07:45 | 08:45 |
| `ciclo-ve` | 13:15 | 07:15 | 08:15 | 09:15 |

Cada corrida produce **una** entrada. Si no hay oportunidad accionable, no
inventa: lo dice y no escribe.

## 6. Coste

Un artículo ronda **11.000-12.000 tokens** (medio millón al mes con tres
mercados). La mayor parte es razonamiento del modelo; el gateway ignora hoy la
orden de bajarlo.
