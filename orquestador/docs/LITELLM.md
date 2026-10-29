# LiteLLM — cómo lo usa el agente

## Gateway

```
base_url: https://alegra-litellm.alegra.com/v1
alias:    alegra-balanced
```

El código **nunca** pide un modelo real: pide el alias que venga en
`EDITORIAL_MODEL_ALIAS` (por defecto `alegra-balanced`). Si mañana existe un
alias propio (`editorial-core`), se cambia esa variable y no se toca código.

Variables en `.env`:

```
LITELLM_API_KEY="…"          # nunca se imprime ni se commitea
LITELLM_BASE_URL="https://alegra-litellm.alegra.com/v1"
EDITORIAL_MODEL_ALIAS="alegra-balanced"
```

## Alias disponibles en el gateway (verificado)

`alegra-balanced`, `alegra-code`, `alegra-fast`, `alegra-router-v2`,
`alegra-claude-router`, `alegra-vision`, `alegra-image`, `cabecera de modelos
directos` (`deepseek/deepseek-v4-flash`, `deepseek/deepseek-v4-pro`,
`moonshot/kimi-k2.6`, `moonshot/kimi-k3`, `zai/glm-5.x`, `qwen/*`,
`openai/gpt-4.1-mini`, `claude-haiku-5-5`, `openai/text-embedding-3-small`).

**No existe `editorial-core`.** Si se quiere un alias propio hay que crearlo en
el gateway (config de LiteLLM o API de administración con clave maestra).

## Trampa encontrada: alias con razonamiento

`alegra-balanced` **razona antes de responder**. Con `max_tokens: 2500` gastaba
todo el presupuesto pensando y devolvía `content` vacío con
`finish_reason: "length"` — el síntoma era «el modelo no devolvió JSON válido»,
que apuntaba al sitio equivocado.

Reglas que se derivan de esto:

1. `max_tokens` mínimo **8000** para briefs (el brief real consumió 5.587 tokens
   de salida, casi todos de razonamiento).
2. Si `content` viene vacío y `finish_reason === 'length'`, el error debe decir
   «se agotó el presupuesto de tokens», no «JSON inválido».
3. La respuesta puede traer `reasoning_content` aparte; el contenido útil está
   solo en `content`.
4. Muchos alias ignoran `response_format: json_object` y devuelven JSON envuelto
   en vallas de Markdown. `extractJson()` lo tolera (vallas → recorte de llaves →
   parseo directo).

## Contrato de evidencia

El brief no puede afirmar nada que no cite un ID de evidencia real
(`gsc.ctr`, `dfs.volume`, `serp.paa`, `ga4.engaged_sessions`…). Las afirmaciones
que citan IDs inexistentes se descartan y se cuentan en el reporte; si ninguna se
sostiene, el brief **no se emite**.

Ninguna cifra del brief la calcula el modelo: todas vienen del reporte
determinista. El modelo interpreta, no mide.

## Coste observado

| Concepto | Valor |
|---|---|
| Brief completo (1 URL) | ~949 tokens entrada + ~5.587 salida |
| Latencia | ~41 s |
| Llamadas por corrida | decisión de diseño, no automática |

El nivel de razonamiento (`low`/`medium`/`high`/`xhigh`) se registra en la traza
pero **no** cambia la llamada: no hay routing automático entre modelos hasta que
existan evaluaciones, como pedía el brief.
