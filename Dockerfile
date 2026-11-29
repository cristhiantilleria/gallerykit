# GalleryKit — one image for the web server and the background worker.
# Build:  docker build -t gallerykit .
# See docs/INSTALL.md (Docker Compose) for the full setup.

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && apt-get update && apt-get install -y --no-install-recommends tini ca-certificates fontconfig fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build && pnpm prune --prod --ignore-scripts

FROM base AS runtime
ARG GALLERYKIT_VERSION=dev
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 GALLERYKIT_VERSION=$GALLERYKIT_VERSION
LABEL org.opencontainers.image.source="https://github.com/cristhiantilleria/gallerykit" \
      org.opencontainers.image.title="GalleryKit" \
      org.opencontainers.image.licenses="LicenseRef-GalleryKit-Commercial"
RUN useradd --system --uid 1001 gallerykit
COPY --from=build --chown=gallerykit /app/node_modules ./node_modules
COPY --from=build --chown=gallerykit /app/.next ./.next
COPY --from=build --chown=gallerykit /app/package.json /app/next.config.ts /app/tsconfig.json ./
COPY --from=build --chown=gallerykit /app/src ./src
COPY --from=build --chown=gallerykit /app/scripts ./scripts
COPY --from=build --chown=gallerykit /app/drizzle ./drizzle
COPY --chown=gallerykit docker/entrypoint.sh /entrypoint.sh
USER gallerykit
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "/entrypoint.sh"]
CMD ["web"]
