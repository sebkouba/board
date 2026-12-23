# The board server, built from this checkout. deploy.sh runs it with the repo as context.
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY . .
RUN npm i -g "$(node -p 'require("./package.json").packageManager')" \
 && pnpm install --frozen-lockfile --filter @vercel/board \
 && cd packages/board && pnpm pack --out /board.tgz

FROM node:22-bookworm-slim
COPY --from=build /board.tgz /tmp/board.tgz
RUN npm i -g /tmp/board.tgz && npm cache clean --force && rm /tmp/board.tgz
# uid 1000 is "seb", like on the host: the board's owner is local:user:seb, and ./data stays seb's.
RUN groupmod -n seb node && usermod -l seb -d /home/seb -m node
USER seb
WORKDIR /home/seb
ENTRYPOINT ["vb"]
