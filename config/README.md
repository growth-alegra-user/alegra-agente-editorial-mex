# Configuración

Políticas versionables y ejemplos sin datos privados. Las credenciales reales deben inyectarse mediante variables de entorno o un gestor de secretos.

`editorial-policy.yaml` conserva las reglas de contenido y validación.
`editorial-decision-policy.yaml` es la política operativa del priorizador:
gobernanza fail-closed, mix 50/30/20, bloqueos duros, P0 y registro con checksum
de los cuatro anexos históricos. Los checksums identifican los archivos fuente;
los anexos binarios no se convierten en datos actuales ni se consultan en cada
ejecución.
