# Staff admin image. Build from the REPOSITORY ROOT:  docker build -f apps/admin/Dockerfile -t resort-admin .
# The admin reads API_URL when it STARTS (set it on the host); the browser never calls the API directly.
FROM node:22-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_MAP_STYLE_URL
ENV NEXT_PUBLIC_MAP_STYLE_URL=$NEXT_PUBLIC_MAP_STYLE_URL

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/ui/package.json packages/ui/
RUN npm ci --ignore-scripts

COPY scripts/copy-maplibre-worker.mjs scripts/
COPY packages packages
COPY apps/admin apps/admin
# No `npm prune`: next.config.ts needs TypeScript when the server starts.
RUN npm run build -w @resort-booking/admin

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages ./packages
COPY --from=build --chown=node:node /app/apps/admin ./apps/admin
USER node
WORKDIR /app/apps/admin
EXPOSE 3001
CMD ["npm", "run", "start"]
