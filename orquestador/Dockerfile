# Imagen del agente editorial IE
#
# Node 22 + Chromium (para las infografías) + el código.
# No incluye secretos: se inyectan como variables de entorno en Coolify.

FROM node:22-bookworm-slim

# Chromium es lo único del sistema que el código necesita en tiempo de ejecución:
# las infografías se renderizan con Chrome headless.
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium ca-certificates fonts-liberation tzdata curl \
    && rm -rf /var/lib/apt/lists/*

ENV CHROME_BIN=/usr/bin/chromium
ENV TZ=America/Mexico_City
ENV NODE_ENV=production

WORKDIR /app

# Dependencias (el proyecto usa solo módulos nativos de Node; esto deja la puerta
# abierta por si se añaden).
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund || true

COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY config ./config
COPY docs ./docs

# Estado, propuestas, respaldos y registros viven aquí: debe ser un volumen.
VOLUME ["/app/data"]

# Servicio por defecto: servidor de aprobación. Los otros procesos se lanzan
# con el comando que indique docker-compose.
EXPOSE 4180 4190
CMD ["node", "src/cli.ts", "aprobaciones"]
