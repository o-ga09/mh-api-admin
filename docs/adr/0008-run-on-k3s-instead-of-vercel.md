---
status: "accepted"
date: 2026-12-05
decision-makers: o-ga09
---

# 管理画面を Vercel ではなく自宅 k3s クラスタ上のコンテナで動かし、MySQL へクラスタ内から直接つなぐ

## Context and Problem Statement

[ADR-0001](0001-nextjs-16-5-on-vercel-private.md) は Vercel へのデプロイを、[ADR-0003](0003-direct-production-mysql-access.md) は Cloudflare Tunnel + Access のサービストークン経由での MySQL 直結を決めた。実装を進めると、Vercel 前提が次の点で成り立たなくなった。

- Vercel 上で `route.go` を動かせるかは、実装前から未確認だった（[ADR-0006](0006-db-access-via-go-gorm-functions.md)、Issue #8）。Hobby プランの Function 数の上限（12）を超えたため、`route.go` を 1 つのキャッチオールにまとめて回避していた（2026-12-04）
- MySQL は TCP のため、Vercel のサーバーレス関数から Tunnel + Access 経由で直接つなげない（Issue #9。オーナーのコメント「できないので、k3s 上で Next.js を動かす」）
- 抽出ジョブ（Vertex AI）の実行時間、DB 接続の管理（サーバーレスでの接続増加）が Vercel では制約になる

Next.js アプリごと自宅 k3s クラスタで動かし、DB へはクラスタ内から届くようにする。

> 区別: 次の「コードに反映済み」はリポジトリ（Dockerfile・workflows・`next.config.ts`）と infra のマニフェストで確認できる事実。「ドキュメント上の決定」は本 ADR で決めたこと。

## Decision Drivers

* MySQL（TCP）へ Cloudflare Tunnel + Access を経由せずに届きたい
* Go Route Handlers（`route.go`）をセルフホストで動かしたい（`next start` / `output: 'standalone'` は記事上可能。ADR-0006）
* MH-API と同じ基盤（k3s + ArgoCD + GHCR）で運用を揃えたい
* 一般公開しない方針（ADR-0001, ADR-0002）は変えない

## Considered Options

* Next.js アプリごと自宅 k3s クラスタにコンテナで置く（standalone 出力 + GHCR + ArgoCD）
* Vercel に置き、DB への経路だけ別に作る（クラスタ内に HTTP の管理用 API を置き Tunnel + Access で公開する）
* ローカルのみで起動する

## Decision Outcome

Chosen option: "Next.js アプリごと自宅 k3s クラスタにコンテナで置く", because Vercel からは MySQL（TCP）へ届かず（Issue #9）、クラスタ内から直接つなげば Tunnel + Access・サーバーレス接続の問題がまとめて消え、Go の入口（`route.go`）も追加の API なしで動かせるから。

### コードに反映済みの事実（2026-12-05 時点の `main`）

- **イメージ**: `Dockerfile`（`node:24-bookworm-slim` の builder / runner。builder に Go 1.26 を入れて `next build` で Go の実行ファイルを作り、runner は `.next/standalone` を `node server.js` で起動。port 3000）。`next.config.ts` は `output: "standalone"` と `experimental.goRoutes: true`
- **ビルドと配布**: `.github/workflows/image.yml`。`main` への push で `ghcr.io/o-ga09/mh-api-admin:<sha>`（Public パッケージ）を push し、infra の `manifests/mh-api-admin/deployment.yaml` の image tag を `main` へ直接 push して更新する（`GH_PAT` Secret が未設定なら更新をスキップ）。PR では build のみ。ArgoCD が `main` を本番へ自動反映する
- **配置（infra リポジトリの `manifests/mh-api-admin/`）**: namespace `mh-api-admin`、Deployment（replicas 1、container 名 `mh-api-admin`）、Service（ClusterIP、3000）、nginx Ingress（`admin.mh-api.com` と `mh-api-admin.home.local`）、SealedSecret `mh-api-admin-secret`
- **DB 接続**: `DB_HOST=mysql.mysql.svc.cluster.local`、`DB_PORT=3306`、`DB_NAME=mh-api-db`、`ADMIN_DB_NAME=mh-api-db`（クラスタ内の直接接続。Tunnel / Access のサービストークンは使わない）。DB ユーザー（Read / Write）・Auth・R2 の値は SealedSecret から注入
- **Auth.js**: `AUTH_URL=https://admin.mh-api.com`、`AUTH_TRUST_HOST=true`（リバースプロキシの背後）
- **管理 API の呼び出し**: `ADMIN_API_BASE_URL=http://127.0.0.1:3000`。Next.js の中継（`/api/proxy/**`）が、同じプロセスが配信する Go の `/api/admin/**` へ署名付きで自己呼び出しする
- **Vercel 固有の設定は削除済み**: `vercel.json`、`scripts/vercel-build.sh`（PR #25）

### ドキュメント上の決定

- ADR-0001 の「Vercel にデプロイする」を本 ADR で置き換える（ADR-0001 は `superseded by ADR-0008`）。**認証だけで非公開を保つ方針、`noindex`、プレビュー相当の環境にも同じ認証をかける方針は引き継ぐ**（ADR-0001 の該当部分、ADR-0002）
- ADR-0003 の「到達経路: Cloudflare Tunnel + Access のサービストークン」は使わない。**Read / Write の接続分離、DDL 権限を持たせない、論理削除、バリデーションを管理画面側に持つ判断はそのまま**
- ADR-0006 の「Vercel 上での `route.go` の対応は未確認」は解消した（Vercel では動かさない）。Go の入口が `route.go` というのは変えない（エンドポイントごとに置く）。キャッチオール 1 本にまとめた理由（Vercel の Function 数の上限）はなくなった。動的ルート（キャッチオール）をやめて静的なルートに戻すことは、Issue #29 で実施した（ADR-0006 の 2026-12-05 変更）
- **ヘルス（ADR-0004 / [02-spec.md](../02-spec.md) §5）の取得**: Vercel Cron は使わない。k3s 上のサーバーが定期的に取得して結果を保存する方向とし、`mh-api` namespace の Pod / Deployment の状態は、クラスタ内で読み取り専用の ServiceAccount を使って Kubernetes API から取得できる（オーナー確認）。**定期実行の仕組み（アプリ内のスケジューラか CronJob か）、ServiceAccount と RBAC の定義（infra 側）、履歴の保存先は未実装・未決定**（Issue #16。[03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md)）
- Vertex AI の呼び出し元もクラスタ内になる。認証方式（サービスアカウントキーなど）は未決定で、Vertex AI の抽出自体が未実装（Issue #15）

### Consequences

* Good, because MySQL へクラスタ内から直接つなげ、Cloudflare Tunnel + Access の設定・サービストークンが不要になる
* Good, because 固定のプロセスで接続プールを持て、サーバーレスでの接続増加・コールドスタート・実行時間の上限の問題がなくなる
* Good, because MH-API と同じ GitOps（ArgoCD）、GHCR、SealedSecret で運用できる
* Bad, because 自宅サーバーとクラスタの運用（イメージのビルド、デプロイ、障害対応）が増え、自宅の回線・電源に可用性が依存する
* Bad, because `route.go` は実験機能のままで、Next.js の更新で仕様が変わるリスクが残る（ADR-0006）
* Bad, because 公開 URL（`admin.mh-api.com`）がインターネットに到達しうる以上、非公開はアプリの認証に依存する点は ADR-0001 と同じ。外部からの経路（Cloudflare Tunnel か、Cloudflare Access などの前段）は infra 側の設定で、このリポジトリからは確認できない（要確認）
* Good, because 本番の `ADMIN_DB_NAME` は `DB_NAME` と同じ `mh-api-db`（設計どおり。管理画面専用テーブルは MH-API 本体と同じ DB に置く。[ADR-0010](0010-admin-tables-in-mh-api-database.md)）。別スキーマにする前提だった ADR-0004 などの記述は取り消した

### Confirmation

- `docker build --platform linux/amd64 .` が通り、`main` へのマージで `image.yml` が GHCR へ push し、infra の image tag が更新される
- `https://admin.mh-api.com` で、未ログイン・許可リスト外のアカウントが拒否される（ADR-0002 の Confirmation）
- 資格情報（DB・R2・`AUTH_*`）がブラウザ向けのバンドルに含まれない（`NEXT_PUBLIC_` を使わない）

## Pros and Cons of the Options

### Next.js アプリごと自宅 k3s にコンテナで置く

* Good, because DB へ直接届き、セルフホストで `route.go` が動く
* Bad, because 運用の手間が増える

### Vercel に置き、クラスタ内に HTTP の管理用 API を置く

* Good, because Vercel の運用の軽さを残せる
* Bad, because 本体とは別の書き込み API を作り、Tunnel + Access で公開する面が増える。`route.go` の Vercel 対応も別途未確認のまま

### ローカルのみで起動する

* Good, because 外部から到達できない
* Bad, because 出先から使えず、ヘルスの定期取得もできない

## More Information

- 置き換える ADR: [ADR-0001](0001-nextjs-16-5-on-vercel-private.md)。一部を置き換える ADR: [ADR-0003](0003-direct-production-mysql-access.md)（到達経路）、[ADR-0006](0006-db-access-via-go-gorm-functions.md)（Vercel 前提）
- PR #25（Dockerfile・standalone・GHCR push）、#26（`DB_NAME` / `ADMIN_DB_NAME` にハイフンを許可）、#27（infra へ PR を作らず `main` へ直接 push）
- Issue #8（Vercel で `route.go` が動くか）・#9（Tunnel 経由の接続）・#17（Dockerfile とマニフェスト）はクローズ済み。#16（ヘルス）・#15（Vertex AI）・#29（動的ルート）は未クローズ
- infra: https://github.com/o-ga09/infra（`manifests/mh-api-admin`）
