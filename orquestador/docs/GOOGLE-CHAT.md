# Publicación en Google Chat

El agente publica en el canal mediante un **webhook entrante** de Google Chat.
Es la única escritura que hace fuera del equipo local, y escribe en un canal,
nunca en el blog.

## Configuración

En `.env`:

```
GCHAT_WEBHOOK_URL="https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…"
```

Se copia desde el `.env` de Hermes con `node scripts/setup-gchat-env.ts`
(no imprime el valor). Para verificar que el webhook vive y en qué espacio
publica: `node scripts/probe-gchat.ts`.

## Uso

```bash
# Digest de las 3 alertas principales de un mercado
npm run notificar -- --market=mx --top=3

# Además, genera el brief si no existe (cuesta una llamada al modelo)
npm run notificar -- --market=mx --top=5 --generar=2

# Solo los briefs, sin repetir la tarjeta de alertas
npm run notificar -- --market=mx --top=1 --digest=no

# Los seis mercados activos
npm run notificar -- --market=all --top=3
```

## Qué se publica

1. **Tarjeta de alertas** — una tarjeta por mercado con título, totales del
   periodo y una línea por alerta: señal, banda de prioridad, puntuación,
   decisión, CTR, posición, impresiones, clics y volumen cuando existe.
2. **Brief** — mensaje de texto con el brief completo, partido en trozos de
   3.800 caracteres si hace falta. El Markdown se traduce al formato de Chat
   (`*negrita*`); Chat no entiende `#` ni `**`.
3. **Pie de la tarjeta** — recuerda que es solo diagnóstico y qué fuentes
   faltaron.

## Límites y trampas encontradas

- **Ritmo**: los webhooks aceptan ≈1 mensaje por segundo por espacio. Un brief
  largo son varios mensajes seguidos y el trozo que cae en el límite devuelve
  **429**. Hay reintento con espera creciente (3 intentos); sin él se perdía un
  trozo del brief en silencio.
- **Tamaño**: máximo ~4.000 caracteres por mensaje. `splitForChat()` corta por
  párrafos y, si un párrafo solo ya excede, lo rebana. Nunca se pierde texto:
  hay prueba que verifica que todos los párrafos llegan.
- **Un webhook no se puede leer**: solo escribe. La verificación posible es la
  respuesta de la API (nombre de mensaje y de espacio), no releer el canal.
- **No hay adjuntos por webhook.** El brief se publica como texto; los `.md`
  quedan en `data/briefs/`. Para adjuntar archivos haría falta la Chat API con
  una cuenta de servicio y un bot, no un webhook.

## Verificación real

```
spaces/AAQAejeIGL8
✔ digest mx · ✔ brief mx (publicado dos veces: el primero perdió un trozo por 429)
✔ digest co · ✔ brief co
✔ digest pa · ✔ brief pa (generado en el momento, 42 s)
```
