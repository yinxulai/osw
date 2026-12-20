FROM node:24-bookworm-slim AS build

ARG NPM_REGISTRY=https://registry.npmmirror.com
ENV NPM_CONFIG_REGISTRY=${NPM_REGISTRY}
RUN npm install --global pnpm@12.14.0

WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches ./patches
COPY vendor ./vendor
COPY apps/apis/package.json ./apps/apis/package.json
COPY apps/app/package.json ./apps/app/package.json
COPY apps/cli/package.json ./apps/cli/package.json
COPY apps/docs/package.json ./apps/docs/package.json
COPY apps/www/package.json ./apps/www/package.json
COPY packages/console/package.json ./packages/console/package.json
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/toolkit/package.json ./packages/toolkit/package.json

# The image only needs the CLI build graph. Ignoring lifecycle scripts avoids
# downloading Electron, which is only used by the desktop packaging path.
RUN pnpm install --frozen-lockfile --ignore-scripts \
  --filter . \
  --filter @one-switch/cli \
  --filter @one-switch/console \
  --filter @one-switch/core \
  --filter @one-switch/contracts

COPY . .

RUN pnpm --filter @one-switch/console run build \
  && pnpm --filter @one-switch/cli run build

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY --from=build --chown=node:node /workspace/apps/cli/output ./output
COPY --from=build --chown=node:node /workspace/packages/core/drizzle ./packages/core/drizzle

RUN mkdir -p /data && chown node:node /data

USER node
VOLUME ["/data"]
EXPOSE 9300 9301
STOPSIGNAL SIGTERM

ENTRYPOINT ["node", "/app/output/index.js"]
CMD ["start", "--data-dir", "/data", "--host", "0.0.0.0", "--management-host", "0.0.0.0"]
