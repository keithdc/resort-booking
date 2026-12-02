# Guest site image. Build from the REPOSITORY ROOT:
#   docker build -f apps/web/Dockerfile -t resort-web --build-arg NEXT_PUBLIC_API_URL=https://api.example.com .
# NEXT_PUBLIC_* values are fixed INTO the build: a different API address needs a new build.
FROM node:22-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_MAP_STYLE_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_MAP_STYLE_URL=$NEXT_PUBLIC_MAP_STYLE_URL

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/ui/package.json packages/ui/
RUN npm ci --ignore-scripts

COPY scripts/copy-maplibre-worker.mjs scripts/
COPY packages packages
COPY apps/web apps/web
# No `npm prune`: next.config.ts needs TypeScript when the server starts.
RUN npm run build -w @resort-booking/web

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/apps/web ./apps/web
USER node
WORKDIR /app/apps/web
EXPOSE 3000
# SITE_URL (read when the server starts) is set on the host, not here.
CMD ["npm", "run", "start"]
