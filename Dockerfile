FROM node:24-bookworm-slim AS build
WORKDIR /site
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY pages/ pages/
COPY src/ src/
COPY site.config.ts ./
COPY scripts/build.ts scripts/build.ts
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /site
COPY --from=build /site/node_modules ./node_modules
COPY --from=build /site/dist ./dist
COPY --from=build /site/package.json ./
COPY --from=build /site/src ./src
USER node
CMD ["node","src/server.ts"]
