# Analítica

La integración de solo lectura combina Google Search Console, GA4 y el inventario
WordPress de IE México. Las credenciales se reciben exclusivamente mediante
`GOOGLE_SERVICE_ACCOUNT_JSON`; el ID de GA4 no se configura: se descubre con la
API de administración y se valida por la existencia de datos bajo `/mexico/`.

```bash
python -m tools.editorial_analytics --days 28
python -m tools.editorial_analytics --days 28 --output /tmp/radar-mexico.json
```

- GSC usa la propiedad exacta `https://blog.alegra.com/`, filtra el prefijo
  `https://blog.alegra.com/mexico/`, solicita `dataState=final` y las dimensiones
  página, consulta, país y dispositivo.
- GA4 consulta sesiones, usuarios, vistas, sesiones con interacción, tasa de
  interacción y `keyEvents` o `conversions` cuando su metadata las expone.
- Todos los rangos cierran en hoy menos dos días. GSC, GA4 y WordPress paginan.
- El transporte conserva caché en memoria durante cinco minutos, reintenta 429 y
  errores transitorios, admite respuestas vacías y nunca incluye cuerpos remotos
  en errores.
- El radar compara el período con el inmediatamente anterior y detecta
  actualización, contenido nuevo, canibalización, crecimiento y pérdida.

La ejecución no contiene llamadas de escritura. No guardes su salida dentro del
repositorio. `publish` continúa bloqueado en el cliente WordPress.
