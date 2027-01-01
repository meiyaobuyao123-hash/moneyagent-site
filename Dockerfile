FROM node:24-bookworm-slim AS build
WORKDIR /site
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY pages/ pages/
COPY src/ src/
COPY site.config.ts ./
COPY scripts/build.ts scripts/build.ts
ARG MODE=staging
ARG EDGE=caddy
ARG PRICE_FEN
ARG RENEWAL_FEN
ARG COMPANY
ARG FILING
ARG CONTACT
ARG RELEASE_VERSION
ARG RELEASE_DATE
ARG RELEASE_OS
ARG RELEASE_SIZE
ARG RELEASE_SHA256
ARG COPY_APPROVED
RUN set -eu; echo "$MODE" > profile; \
    if [ "$MODE" = production ]; then node scripts/build.ts --production && mv dist-production dist && node --input-type=module -e "import {productionSite} from './src/public-config.ts';import fs from 'node:fs';fs.writeFileSync('public.json',JSON.stringify(productionSite(process.env)))"; \
    else npm run build && echo '{}' > public.json; fi && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /site
COPY --from=build /site/node_modules ./node_modules
COPY --from=build /site/dist ./dist
COPY --from=build /site/package.json ./
COPY --from=build /site/src ./src
COPY --from=build /site/profile /site/public.json ./
COPY ops/notify.mjs ./notify.mjs
# root 完成构建，应用只需要遍历公开源码目录和读取文件。秘密目录在运行时单独挂载。
RUN chmod -R a+rX /site/src /site/dist && chmod a+r /site/package.json /site/profile /site/public.json /site/notify.mjs
USER node
RUN node --check src/server.ts && node --input-type=module -e "import './src/site.ts'; import './src/outbox.ts'"
CMD ["node","src/server.ts"]
