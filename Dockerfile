FROM node:22.23.5-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts/copy-runtimes.mjs ./scripts/
RUN npm ci --include=dev

COPY next.config.ts tsconfig.json ./
COPY src ./src
COPY public ./public
COPY services ./services
COPY scripts ./scripts
COPY db ./db
# Shown in 后台 → 系统状态: docker build --build-arg APP_COMMIT=$(git rev-parse --short HEAD)
ARG APP_COMMIT=
RUN npm run build && mkdir -p data && chown -R node:node .next data

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_DRIVER=postgres
USER node
EXPOSE 3000
# /api/health answers 200 when the app and its database connection work (503 otherwise).
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["sh", "-c", "if [ \"$DATABASE_MIGRATE_ON_START\" = 1 ]; then node --import tsx scripts/migrate.ts || exit $?; fi; exec node scripts/next-server.mjs start"]
