# Notificaciones operativas en Google Chat

El cierre del pipeline diario emite, como operación *best effort*, un único aviso por
`run_id + post_id`. El aviso ocurre después de guardar el reporte final: un error de
Chat no modifica ni elimina el borrador, no reintenta WordPress y no desbloquea
`publish`.

## Formato

- 🟢 **BORRADOR LISTO**: título, acción (`create`/`optimize`), ID y enlace de
  edición, slug, score editorial, score real de Rank Math o `pendiente`, recursos,
  tres señales, fuentes primarias y alternativas descartadas.
- 🟡 **REVISIÓN NECESARIA**: ID del borrador, validaciones pendientes, revisión
  humana y enlace de edición.
- 🔴 **EJECUCIÓN BLOQUEADA**: etapa, categoría segura y acción humana. Nunca se
  copian excepciones, respuestas remotas, trazas ni secretos.

## Operación segura

Configura exclusivamente `GCHAT_WEBHOOK_URL` en el entorno. El cliente rechaza
cualquier destino que no sea HTTPS en `chat.googleapis.com`, no sigue redirects,
usa timeout de conexión/lectura de 3.05/8 segundos y realiza como máximo tres
intentos para timeouts, HTTP 429 o 5xx. La URL no se imprime, persiste ni registra.

La CLI recibe un reporte JSON ya terminado:

```bash
python -m tools.google_chat_notify artifacts/run/report-notification.json
```

Los recibos privados se guardan por defecto en `.gchat-receipts/` junto al reporte,
usando solo el hash SHA-256 de `run_id + post_id`. Puede indicarse otra ruta con
`--receipt-dir`. El resultado de consola contiene únicamente `sent`, `duplicate` y
una categoría segura; nunca incluye la respuesta ni el webhook.

Para una prueba operativa, incluye `"test": true` en el JSON. El encabezado se
mostrará como `PRUEBA — BORRADOR LISTO`; esto no ejecuta el pipeline ni accede a
WordPress.
