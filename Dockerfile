# MH-API（github.com/o-ga09/MH-API）の Dockerfile と同じ構成: ビルド用ステージで Go バイナリを作り、
# 実行用ステージ（ubuntu:22.04）にバイナリだけを COPY する。マイグレーションは ./migrate（-command up）。
#
# 管理画面の API は Next.js の route.go（Vercel 上）で動くため、常駐する API のバイナリ・イメージはない。
# 本番で動かすのはこのマイグレーション用イメージだけ（ArgoCD の PreSync フックの Job）。
# 将来 cmd/api のような常駐プロセスを足すときは、MH-API と同じく builder ステージと deploy-api ステージを足し、
# その deploy ステージにも migrate を COPY して、同じイメージで Job を動かせるようにする。
#
#   docker build --platform linux/amd64 -t mh-api-admin-migration --target deploy-migration .

# マイグレーション用バイナリを作るステージ（SQL は migrations パッケージの embed でバイナリに入る）
FROM golang:1.26-alpine AS deploy-migration-builder

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
COPY migrations ./migrations

RUN CGO_ENABLED=0 go build -trimpath -ldflags "-w -s" -o migrate ./cmd/migrate

#-----------------------------------------------
# マイグレーション デプロイ用（ArgoCD PreSync の Job: command ["./migrate", "-command", "up"]）
FROM ubuntu:22.04 AS deploy-migration

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY --from=deploy-migration-builder /app/migrate .

CMD ["./migrate", "-command", "status"]
