# API image. Build from the REPOSITORY ROOT:  docker build -f apps/api/Dockerfile -t resort-api .
# Two targets (see docs/20-staging-deploy.md):
#   (default)        the server
#   --target tools   one-off jobs with the full install: npm run migrate, db:setup-roles, db:verify-roles
FROM node:22-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Manifests first, so the install layer is reused until a dependency changes.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/ui/package.json packages/ui/
RUN npm ci --ignore-scripts

COPY packages/shared-types packages/shared-types
COPY apps/api apps/api
RUN npm run build -w @resort-booking/api

# One-off jobs (migrations and role setup run through ts-node, which the server image does not carry).
FROM build AS tools
ENV NODE_ENV=production
WORKDIR /app/apps/api
CMD ["npm", "run", "migrate"]

FROM build AS prod-deps
RUN npm prune --omit=dev --ignore-scripts

FROM node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3002
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/packages/shared-types ./packages/shared-types
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/
COPY --from=prod-deps --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
USER node
WORKDIR /app/apps/api
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
