# Despliegue en Coolify — qué falta y qué necesita

Estado: **preparado, no desplegado**. No se ha contratado ni desplegado nada.

## Cómo queda el proyecto

```
Dockerfile            Node 22 + Chromium (infografías) · volumen /app/data
docker-compose.yml    3 servicios: aprobaciones, diseno, ciclo
scripts/cron-ciclo.sh corrida programada por mercado
```

El servidor de aprobación y la vista previa son procesos que nunca terminan;
el ciclo es un trabajo que arranca, produce y muere. Los tres leen y escriben
`/app/data`, que debe ser un **volumen persistente**.

## Qué debe persistir

| Ruta | Contenido | Consecuencia si se pierde |
|---|---|---|
| `data/estado/` | trabajos, pasos, errores | se repiten trabajos ya hechos |
| `data/propuestas/` | artículos, briefs, infografías | se pierde el trabajo editorial |
| `data/aprobaciones/` | decisiones y pendientes | se pierde la trazabilidad de quién aprobó |
| `data/reportes/` | métricas por mercado | hay que volver a pagar las consultas |
| `data/intervenciones/` | respaldos antes de tocar una entrada | **no habría vuelta atrás** |

## Variables de entorno (nombres, nunca valores en este documento)

```
LITELLM_BASE_URL            LITELLM_API_KEY        EDITORIAL_MODEL_ALIAS
EDITORIAL_MODEL_ALIAS_ARTICULO                     AHREFS_API_TOKEN
EDITORIAL_MODEL_ALIAS_REPARACION                   EDITORIAL_REPARACION_INTENTOS
EDITORIAL_COOLDOWN_DIAS     EDITORIAL_MINIMO_SEO   EDITORIAL_TOKENS_DIA
GSC_SA_PATH                 WP_USER                WP_APP_PASSWORD
GCHAT_WEBHOOK_URL           APP_SECRET             APPROVAL_BASE_URL
APPROVAL_ACTOR              DATABASE_URL           REDIS_URL
```

`EDITORIAL_MODEL_ALIAS_REPARACION` (por defecto `alegra-fast`) es el alias del
**último** intento de redacción: los dos primeros escriben y corrigen con el
alias del artículo, el tercero solo corrige los bloques que faltan.
`EDITORIAL_REPARACION_INTENTOS` (por defecto 3) es el número de intentos del
bucle `generar → evaluar → reparar`; `1` lo apaga.
`EDITORIAL_MODEL_ALIAS_TITULOS` (por defecto el de reparación, o `alegra-fast`)
es el alias de la intervención mínima: cuando la hipótesis es de CTR solo se
reescriben título y meta, con una llamada corta y sin tocar el cuerpo.
`EDITORIAL_COOLDOWN_DIAS` (por defecto **45**) son los días que una URL queda
intocable después de intervenirla: una página necesita reindexarse y reposicionar
antes de que medirla diga algo. Al vencer el plazo, si el CTR sigue muy por
debajo de lo esperado para su posición, la URL no se vuelve a intervenir: pasa a
`AUDIT_REQUIRED` (auditar página, SERP y snippet antes de escribir).

### Saber si el cron corrió

Cada corrida deja un latido en `data/estado/corridas/<mercado>.json` (inicio,
disparador `cron` o `manual`, fin, resultado y último paso) y una línea en
`data/estado/corridas.log`. Una Scheduled Task que falla no avisa: si quieres
comprobar que el disparador automático funciona, mira ese archivo.

```
cat /app/data/estado/corridas/mx.json
tail -5 /app/data/estado/corridas.log
```

### El volumen de `/app/data` no es opcional

El contenedor se recrea en cada despliegue: **sin un volumen persistente en
`/app/data` se pierde todo** lo que hace valiosa una corrida:

- el estado de los trabajos (`data/estado`), que es lo que evita repetir trabajo
  y lo que sostiene el reloj de 45 días por URL;
- los **respaldos antes de tocar una entrada** (`data/intervenciones`): sin ellos
  no hay vuelta atrás;
- el contador de tokens del día;
- la caché de lo que se paga (brief de 24 h y volumen de Ahrefs de 24 h). Si el
  contenedor arranca vacío, el reintento de una corrida vuelve a pagar el brief
  completo y otra vez las unidades de Ahrefs.

En Coolify: **Persistent Storage → Add**, nombre `editorial-data`, destino
`/app/data`. El `docker-compose.yml` del repositorio ya lo declara; si la
aplicación se despliega como Dockerfile suelto, hay que crearlo a mano.

Verificación sin gastar tokens: dentro del contenedor, `echo ok > /app/data/prueba.txt`,
redesplegar y `cat /app/data/prueba.txt`. Si el archivo sigue ahí, el volumen está
montado; si no aparece, no lo está.

Fuentes de datos del agente: **Ahrefs** (volumen, dificultad, SERP) y **Search
Console** (clics, impresiones, posición). DataForSEO se retiró por completo: no
hay variables, ni conector, ni host en la lista blanca.

`GSC_SA_PATH` apunta al JSON de la cuenta de servicio: se monta como secreto en
`/app/secrets/` y **no** se copia dentro de la imagen.

## Dependencias locales que hay que quitar

1. **Ruta absoluta de la cuenta de servicio** (`C:\Users\ferna\Cowork\...`).
   En el servidor debe venir de `GSC_SA_PATH`, que el código ya lee por variable.
2. **Chrome del sistema.** En el contenedor se instala Chromium y se resuelve por
   `CHROME_BIN`; `src/jobs/infographic.ts` ya busca rutas de Linux además de Windows.
3. **`.env` local.** En Coolify son variables del servicio.
4. **Puertos 4180 y 4190.** Deben publicarse solo si hace falta; `APPROVAL_BASE_URL`
   debe ser el dominio HTTPS real, o los enlaces del canal seguirán apuntando a localhost.
5. **Rutas `data/` relativas al proyecto.** Ya se resuelven con `ROOT`; en el
   contenedor cuelgan de `/app/data`, que es el volumen.

## Programación

En Coolify, tres opciones válidas:

1. **Scheduled Task** del propio Coolify apuntando a `node scripts/ciclo.ts --market=mx`.
2. **Cron del contenedor** con `scripts/cron-ciclo.sh` (documentado arriba).
3. **Servicio externo** que llame por HTTP — no implementado todavía.

Recomendación: una corrida diaria por mercado, escalonada 10 minutos entre países
para no encadenar llamadas a DataForSEO.

## Antes de encender el ciclo en el servidor

1. Verificar que las cinco variables de datos responden desde el contenedor.
2. Correr `--max=1` una vez y revisar que `/app/data/estado/ciclo.json` se escribe.
3. Probar el flujo de aprobación con un enlace real (dominio HTTPS).
4. Confirmar que `data/intervenciones/` persiste fuera del contenedor.

## Lo que sigue bloqueado a propósito

- **Crear borradores en WordPress**: requiere abrir la ruta de medios (`POST /wp/v2/media`)
  y la de creación (ya abierta). Hoy el ciclo deja propuestas en disco.
- **Subir la infografía**: necesita esa misma ruta de medios.
- **Publicar**: no existe ruta habilitada y no debe existir sin aprobación humana.
