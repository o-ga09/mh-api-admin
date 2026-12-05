# 管理画面（Next.js + Go route.go）を k3s で動かすイメージ。
#   docker build --platform linux/amd64 -t mh-api-admin .
#
# Next.js の goRoutes（Turbopack）は next build で Go の実行ファイルを作る。ビルドには Go が要り、
# 実行（next start / standalone）には要らない。Go は CGO 無効でビルドされ、依存は事前に go mod download が必要。
# 実行ファイルはビルドしたマシンの OS / アーキテクチャ向けなので、builder と runner は同じ Debian 系の Node イメージにそろえる。

ARG NODE_VERSION=24
ARG GO_VERSION=1.26
ARG PNPM_VERSION=10.20.0

FROM golang:${GO_VERSION}-bookworm AS go

#-----------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS builder

ARG PNPM_VERSION

# slim には CA 証明書が無く、go mod download が proxy.golang.org に TLS 接続できないため入れる
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g pnpm@${PNPM_VERSION}

COPY --from=go /usr/local/go /usr/local/go
ENV PATH="/usr/local/go/bin:${PATH}" \
    NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY go.mod go.sum ./
# Next.js は Go を GOPROXY=off でコンパイルするため、先にモジュールをキャッシュへ取得しておく
RUN go mod download

COPY . .
RUN pnpm run build

#-----------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runner

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# slim には CA 証明書が無く、API 死活・R2 など外部 HTTPS への接続が証明書検証で失敗するため入れる
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# standalone には Go の実行ファイル（実行権限つき）が含まれる
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

USER node
EXPOSE 3000

CMD ["node", "server.js"]
