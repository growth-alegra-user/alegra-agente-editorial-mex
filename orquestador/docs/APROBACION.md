# Aprobación humana

## El circuito

```
alerta (GSC + DataFORSEO)  →  brief (modelo, con evidencia)  →  tarjeta en Chat
                                                                     ↓ botón
                                                        página de aprobación
                                                        (servicio propio)
                                                                     ↓
                                              registro append-only + auditoría
                                                                     ↓
                                                    ejecución (cuando exista)
```

**Aprobar no publica nada.** La página de aprobación es nuestra, no WordPress.
Solo registra que una persona autorizó una intervención concreta con una URL
concreta. El ejecutor —que todavía no existe— leería ese registro.

## Cómo se protege

| Pieza | Cómo |
|---|---|
| Enlace | Token firmado con HMAC-SHA256 (`APP_SECRET`) |
| Alteración | Cambiar la URL invalida la firma: se prueba en tests |
| Caducidad | 7 días por defecto |
| Reutilización | Queda registrada la decisión; la página lo muestra |
| Identidad | `APPROVAL_ACTOR` registra quién decidió |
| Historial | JSONL append-only: nunca se reescribe, si alguien decide dos veces quedan las dos |
| Confusión de propuestas | El `nonce` del enlace debe coincidir con el del token |

El registro vive en `data/aprobaciones/log.jsonl`.

## Cómo se usa

```bash
npm run aprobaciones          # inicia el servicio (puerto 4180)
npm run notificar -- --market=mx --top=3   # publica tarjetas con botón
```

Cada alerta de la tarjeta lleva un botón **«Revisar y aprobar»**. Al pulsarlo se
abre la página con la URL, la acción propuesta y dos botones: Aprobar / Descartar.

Para probar sin pasar por el canal:

```bash
node scripts/crear-enlace.ts --market=do --index=0
```

## Variables

```
APP_SECRET="…"                       # ≥16 caracteres; firma los enlaces
APPROVAL_BASE_URL="http://localhost:4180"
APPROVAL_PORT="4180"
APPROVAL_ACTOR="fernanda"
```

## Lo que falta para que sea real en el móvil

`APPROVAL_BASE_URL` hoy apunta a `localhost`: funciona desde este ordenador y no
desde el teléfono. En Coolify pasa a ser el dominio público del servicio, y los
mismos botones funcionan desde cualquier dispositivo. No hay que cambiar código:
es una variable.

## Decisión pendiente: borradores en WordPress

Pediste que el agente te mande **la URL del borrador**. Eso sí es una escritura en
WordPress, y hoy el guardia la bloquea. Para habilitarla haría falta una excepción
estrecha, con estas condiciones:

1. Una sola ruta: `POST /wp-json/wp/v2/posts` con `status=draft`.
2. Prohibido `status=publish`, y prohibido `PATCH`/`DELETE` sobre artículos
   existentes: el agente no toca contenido vivo, ni slugs, ni canonicals.
3. Solo se crea el borrador **después** de una aprobación registrada.
4. Atribución: con tu usuario, WordPress diría que lo escribiste tú. Un usuario
   de servicio (rol Autor o Editor) deja claro quién lo creó.
5. Cada borrador deja su entrada en el registro con el ID de WordPress devuelto.

Sin esa autorización explícita, el flujo se queda en: brief aprobado → contenido
generado en `data/borradores/` → se te avisa con la ruta, pero **no** existe una
URL de WordPress.
