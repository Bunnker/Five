# Build from the repository root, or the unpacked source bundle.
FROM node:24.14.1-bookworm-slim AS dependencies
RUN npm install --global pnpm@10.33.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/package.json
COPY packages/api-contract/package.json packages/api-contract/package.json
RUN pnpm install --frozen-lockfile --filter @five/backend...

FROM dependencies AS build
COPY apps/backend/tsconfig*.json apps/backend/
COPY apps/backend/src apps/backend/src
COPY packages/api-contract/src packages/api-contract/src
RUN pnpm --filter @five/backend build

# Run once from a controlled machine/job with access to the target PostgreSQL.
# Never run migrations on every HTTP replica startup.
FROM build AS migrations
COPY apps/backend/migrations apps/backend/migrations
COPY apps/backend/scripts/admin-credentials.ts apps/backend/scripts/admin-credentials.ts
USER node
WORKDIR /app/apps/backend
ENTRYPOINT ["pnpm", "exec", "node-pg-migrate", "-j", "mts"]
CMD ["up"]

FROM dependencies AS production-dependencies
RUN rm -rf node_modules apps/backend/node_modules packages/api-contract/node_modules \
    && pnpm install --prod --frozen-lockfile --filter @five/backend...

FROM node:24.14.1-bookworm-slim AS http
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=production-dependencies /app/packages/api-contract/node_modules ./packages/api-contract/node_modules
COPY apps/backend/package.json ./apps/backend/package.json
COPY packages/api-contract/package.json ./packages/api-contract/package.json
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
COPY packages/api-contract/src ./packages/api-contract/src
COPY deploy/wechat-cloudrun/start-http.mjs ./deploy/start-http.mjs
USER node
WORKDIR /app/apps/backend
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||process.env.HTTP_PORT||8080)+'/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/app/deploy/start-http.mjs"]
