# Prioridades editoriales: Codex decide, el orquestador ejecuta

Codex no escribe en WordPress. Su único trabajo aquí es **detectar qué es noticia
y dejarlo en un archivo**. El orquestador lee ese archivo, decide la intervención
y la ejecuta. Así hay una sola mano sobre el blog y ninguna automatización puede
publicar por su cuenta.

## El contrato

| Quién | Qué hace | Dónde |
|---|---|---|
| Codex (radar) | Detecta novedades normativas y las escribe | `config/editorial/prioridades/<mercado>.radar.json` |
| Nosotras | Curamos y validamos contra el ejemplar de la Gaceta | `config/editorial/prioridades/<mercado>.json` |
| Orquestador | Lee ambos, decide y ejecuta; nunca crea sobre un tema con URL | `scripts/ciclo.ts` |

**Precedencia:** si el radar propone un tema que ya está curado, **se descarta el
del radar completo**, incluida su validación. Un titular no puede degradar un
hecho verificado.

**Validación:** el radar solo puede escribir `"estado": "pendiente"`. Un
`"validada"` exige hechos con artículo, y eso solo lo puede escribir quien leyó
el texto. El validador rechaza lo demás.

## Formato del archivo del radar

```json
{
  "actualizado": "2026-11-25",
  "items": [
    {
      "id": "ve-facturacion-snat-2026-00093",
      "semaforo": "rojo",
      "accion": "intervenir",
      "noCrear": true,
      "url": "https://blog.alegra.com/venezuela/sistema-de-facturacion-homologado-por-el-seniat/",
      "tema": "facturación electrónica y homologación de medios",
      "consultas": ["facturacion electronica venezuela", "snat/2026/00093"],
      "coberturaActual": "El artículo solo cubre la derogatoria de la 00084.",
      "novedad": {
        "providencia": "SNAT/2026/00093",
        "materia": "normas generales y medios para emisión de facturas",
        "publicacionDeclarada": "Gaceta Oficial 43.484 del 21 de octubre de 2026"
      },
      "incorporar": ["medios digitales y máquinas fiscales", "contingencias", "regularización"],
      "fuentes": [
        { "tipo": "texto oficial", "nombre": "Gaceta 43.484", "url": "https://www.marambio-hlb.com/..." }
      ],
      "validacion": {
        "estado": "pendiente",
        "motivo": "Detectada en la Gaceta; falta leer el ejemplar línea por línea."
      },
      "decision": "Intervenir la URL existente; no crear otra."
    }
  ]
}
```

### Campos y reglas

| Campo | Regla |
|---|---|
| `id` | Minúsculas, números y guiones, mínimo 4 caracteres, único |
| `semaforo` | `rojo` \| `amarillo` \| `verde` |
| `accion` | `intervenir` (exige `url` del mercado) \| `crear` (sin `url`) \| `mantener` |
| `tema` | Mínimo 8 caracteres; es la clave de precedencia contra el archivo curado |
| `consultas` | Al menos una, mínimo 8 caracteres cada una. Con esto el agente empareja el tema con una corrida |
| `validacion.estado` | **Solo `pendiente`** desde el radar |
| `validacion.motivo` | Obligatorio, mínimo 10 caracteres |
| `noCrear` | `true` cuando ya existe una URL y no debe abrirse otra |

Si el radar no está seguro de la URL, **no la inventa**: omite `url`, usa
`accion: "crear"` y deja el tema como pendiente.

## Comprobación antes de dejarlo

```bash
node scripts/validar-prioridades.ts --market=ve
```

Sale con código 0 y `sin problemas` o lista los errores con el índice y el id.
Un archivo inválido **no se ignora en silencio**: el ciclo no debe correr con él.

## Qué hace el orquestador con esto

1. Las registra al inicio de cada corrida y las imprime, se trabajen o no.
2. Si la corrida iba a **crear** una pieza sobre un tema con `noCrear`, se detiene
   antes del brief, consume el tema y avisa qué URL toca intervenir. Cero tokens.
3. El bloque de la prioridad entra al prompt del brief y del artículo **solo si el
   tema coincide**, y:
   - con `pendiente`: prohíbe afirmar número de Gaceta, fecha efectiva, plazos y
     detalle de cada medio;
   - con `validada`: lista los hechos con su artículo y lo que **no** se le
     atribuye a la norma.
4. Las añade al aviso diario en su propio bloque «Prioridades editoriales».

## Instrucción para Codex

Pegar tal cual en la automatización o en el chat de Codex:

```
Actúa como radar de novedades normativas de Inteligencia Empresarial (Alegra) para
México, Panamá y Venezuela por separado. Cada país, sus fuentes y su moneda; no
mezcles normativa entre países.

TU ÚNICO TRABAJO ES ESCRIBIR UN ARCHIVO. No publiques, no edites WordPress, no
crees borradores, no llames a los MCP de los blogs. No tienes permiso de escritura
fuera del archivo que se indica.

1. Revisa las fuentes oficiales del país (DOF/SAT para México; Gaceta Oficial,
   DGI, MEF, CSS, MITRADEL para Panamá; Gaceta Oficial y SENIAT para Venezuela).
2. Detecta solo novedades que cambien una obligación, una tasa, un plazo o un
   trámite para una pyme.
3. Por cada novedad, comprueba si el blog ya tiene una URL que la cubra. Si la
   tiene, la novedad es una INTERVENCIÓN sobre esa URL. Si no, es una CREACIÓN.
4. Escribe el resultado en:
   config/editorial/prioridades/<mercado>.radar.json
   con el formato de docs/PRIORIDADES-RADAR.md.

REGLAS DURAS
- "validacion.estado" siempre es "pendiente". No eres tú quien valida: tú detectas.
- No inventes URLs. Si no estás seguro de la URL existente, usa accion "crear".
- Copia el número de providencia y la fecha exactamente como aparecen. Si no los
  pudiste leer en la fuente, no los escribas: deja el tema en "pendiente" y dilo
  en "motivo".
- No uses el título de una noticia como si fuera el texto de la norma.
- Al terminar, ejecuta: node scripts/validar-prioridades.ts --market=<mercado>
  y no des el trabajo por terminado si devuelve errores.
```

## Lo que este puente NO hace

- No valida por ti: un tema detectado sigue siendo una pista hasta que alguien lea
  el ejemplar de la Gaceta o el decreto. Por eso el radar solo escribe `pendiente`.
- No publica: el radar no tiene acceso de escritura a WordPress.
- No sustituye al carril de demanda de Search Console: eso lo sigue calculando el
  orquestador con sus propios datos.
