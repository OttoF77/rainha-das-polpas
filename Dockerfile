FROM node:22-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# Copia manifestos de dependências para aproveitar cache de camadas
COPY package.json package-lock.json ./

# Instala dependências no builder com cache mount (fallback para npm install se houver divergência de optionalDeps entre versões do npm)
RUN --mount=type=cache,target=/root/.npm sh -c 'npm ci || npm install --no-audit --no-fund'

# Garante que os binários nativos necessários para a plataforma Linux estão presentes
RUN npm install --no-save lightningcss-linux-arm64-gnu @tailwindcss/oxide-linux-arm64-gnu 2>/dev/null || \
    npm install --no-save lightningcss-linux-x64-gnu @tailwindcss/oxide-linux-x64-gnu 2>/dev/null || true

# Copia o restante dos arquivos do projeto
COPY . .

ARG NEXT_PUBLIC_SITE_URL=https://rainhadaspolpas.sysotto.com
ARG NEXT_PUBLIC_BASE_PATH=""
ARG NEXT_PUBLIC_SITE_SLUG=rainhadaspolpas
ARG NEXT_PUBLIC_WHATSAPP_PHONE

ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH \
    NEXT_PUBLIC_SITE_SLUG=$NEXT_PUBLIC_SITE_SLUG \
    NEXT_PUBLIC_WHATSAPP_PHONE=$NEXT_PUBLIC_WHATSAPP_PHONE \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production

RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ARG IMAGE_VERSION=1.0.0
ARG IMAGE_REVISION=unknown
LABEL org.opencontainers.image.title="Rainha das Polpas Storefront" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.revision="${IMAGE_REVISION}"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 SYSOTTO_SITES_INDEXABLE=false
ARG NEXT_PUBLIC_BASE_PATH=""
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 --start-period=5s \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000'+(process.env.NEXT_PUBLIC_BASE_PATH||'')+'/healthz',{redirect:'error'}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
