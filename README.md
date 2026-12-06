# mh-api-admin

MH-API 管理画面（個人用）。設計は [docs/](docs/README.md) を参照。API 仕様（OpenAPI）は [公開ドキュメント](https://o-ga09.github.io/mh-api-admin/)（GitHub Pages で公開）。

> 現状: Google ログイン + 許可リストの認証（Auth.js）、管理 API（Go）への署名付きクライアント、データ・ステージング・監査ログ・ヘルス（DB のみ）・素材の署名付き URL の画面接続まで。抽出ジョブ（Vertex AI。API・ワーカー・画面）、修正後データの保存、素材一覧まで接続済み（Issue #15。実際の Vertex AI・R2 は未確認）。

## 開発

```sh
pnpm install
pnpm run dev          # http://localhost:3000
pnpm run lint
pnpm run build
pnpm test              # 署名・許可リスト・ルート保護・API クライアント・中継・MSW ハンドラの単体テスト + 主要画面のコンポーネントテスト（Go 側は go test -race ./internal/...）
pnpm run test:e2e      # Playwright E2E（認証ガード・主要画面の操作・ライト/ダーク表示確認）
node scripts/check-contrast.mjs        # ライト/ダークの文字コントラスト(WCAG AA 4.5:1)を検証
node scripts/screenshots.mjs           # AUTH_SECRET、ALLOWED_SUBS=screenshot-owner、NEXT_PUBLIC_API_MOCKING=enabled を付けた dev サーバー(-p 3100)を起動した状態で docs/screenshots/ に出力
node scripts/e2e-api.mjs               # テスト用 DB に繋いだ API 付きの dev サーバー(-p 3100)に対して、一覧・作成・更新・削除・承認・却下を画面操作で通す（下記）
```

### データの流れと、モック（MSW）

- 画面（クライアント）は TanStack Query のフック（`lib/queries/*`）から、fetch の API クライアント（`lib/api/client.ts` の `AdminApiClient`）で **同一オリジンの `/api/proxy/**`** を呼ぶ。
- `/api/proxy/**`（`app/api/proxy/**/route.ts`、エンドポイントごと。中身は `lib/api/proxy-route.ts` と `lib/api/proxy.ts`）は Next.js の Route Handler。**ログイン中の操作者（Auth.js のセッション + 許可リスト）を検証**し、HMAC 署名（`AUTH_SHARED_SECRET`）を付けて Go の管理 API `/api/admin/**`（`ADMIN_API_BASE_URL`）へ中継する。署名シークレットはブラウザに渡らない（ブラウザは署名を作れないので、Go の API を直接は呼ばない）。書き込み系は同一オリジンのリクエストだけ受ける。
- モック: `NEXT_PUBLIC_API_MOCKING=enabled` で、ブラウザの Service Worker（**MSW**）が `/api/proxy/**` への呼び出しを `mocks/handlers.ts` のメモリ上のデータで返す。DB・API なしで UI を開発するための切り替えで、書き込みはそのタブのメモリにだけ反映される（再読み込みで元に戻る。画面上部に警告が出る）。**認証は本番と同じ Auth.js（Google ログイン + 許可リスト）のまま**で、バイパスはない。本番ビルド（`NODE_ENV=production`）では常に無効。自動操作が要るとき（スクリーンショット・E2E）は、テスト側が `AUTH_SECRET` で署名したセッション Cookie を付ける（`scripts/screenshots.mjs` / `scripts/e2e-api.mjs`。アプリ本体にはテスト用の入口がない）。
- `mocks/handlers.ts` は `msw/node` でも使える（`mocks/handlers.test.ts` が API クライアントとの往復を検証する）。

### 接続の範囲

| 画面 | 接続 |
|---|---|
| データ管理（一覧・検索・フィルタ・ページング・取得・作成・更新・削除） | API |
| 承認待ち（一覧・承認 = 本番へ反映・却下）、監査ログ | API |
| ヘルス | データベースの死活だけ API。API 死活・R2・実行基盤（Pod / Deployment）・履歴は**未接続**（モック値。Issue #16） |
| 素材アップロード・抽出ジョブ | R2 の署名付き URL の発行とブラウザからの直接アップロード、「抽出を開始」（抽出ジョブの作成）、抽出ジョブの一覧・再実行、候補の手動登録は API。ジョブは Vertex AI が未設定（`VERTEX_PROJECT`）だと作成時に 503 と表示する |
| 抽出結果レビュー | ジョブ（進行中は自動更新）、候補と素材のプレビュー（署名付き URL）、候補の値の修正の保存（修正後データ）、承認・却下、失敗したジョブの再実行は API |

### R2 へのブラウザからの直接アップロード（CORS の設定が要る）

素材（画像・動画）は、サーバーを通さず、ブラウザが発行された署名付き URL へ**直接 PUT** する（`components/extract/UploadForm.tsx`。署名付き URL の発行は `POST /api/proxy/media/upload-url`）。素材のプレビュー（署名付き GET）も同じく、ブラウザから R2 へ直接つなぐ。このため、R2 のバケット（`mh-api-admin`）に **CORS の設定が必要**（Cloudflare ダッシュボード → R2 → バケット → Settings → CORS policy）:

```json
[
  {
    "AllowedOrigins": ["https://admin.mh-api.com"],
    "AllowedMethods": ["PUT", "GET"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

- ローカルで実 R2 を試すときは、`AllowedOrigins` に `http://localhost:3000` などを足す。設定が無いと、画面は「R2 に接続できませんでした（ネットワーク、または R2 の CORS 設定を確認してください）」と表示する
- 署名付き URL の署名には `Content-Type` と `Content-Length` が含まれる。画面は API が返した `headers`（`Content-Type`）をそのまま付けて PUT する
- バケットは非公開のまま（署名なしでは取得できない。[ADR-0005](docs/adr/0005-store-source-media-in-r2.md)）。**実際の R2 での確認は未実施**（CORS は Cloudflare 側の設定で、コードからは確認できない。[実装前チェックリスト](docs/03-pre-implementation-checklist.md)）

### 画面の状態の確認

- 読み込み中: 各画面のスケルトン（`components/ui/LoadingState`。TanStack Query の `isPending`）。画面遷移の間は `app/(admin)/loading.tsx`。空・絞り込み 0 件: 各一覧の空表示。
- エラー: API の統一エラー形式（`docs/api/openapi.yaml` の Error）を `lib/api/errors.ts` でユーザー向けの文言にして、ページ内に表示する（再読み込みボタン付き。401 / 403 / 404 / 409 / 422 / 5xx / 接続失敗 / API 未設定 / 応答がスキーマに合わない）。422 は項目別にフォームへ出す。
- 実際の見た目の確認: `node scripts/api-fault-proxy.mjs`（API の応答を 401・403・500 などに差し替えるプロキシ）を挟み、`ADMIN_API_BASE_URL=http://127.0.0.1:3200` にして、`echo 401 > /tmp/admin-api-fault` のように切り替える。API 未設定は `ADMIN_API_BASE_URL` を空にする。

### API を使った結合確認

テスト用の MySQL（本番ではない。`docs/api/README.md` の「実行」と同じ手順でスキーマとユーザーを作る）に繋いだ API 付きの dev サーバーを、`AUTH_SECRET` と `ALLOWED_SUBS=e2e-owner`、`AUTH_SHARED_SECRET`、`ADMIN_API_BASE_URL=http://127.0.0.1:3100` を付けて `pnpm run dev -- -p 3100` で起動し、`node scripts/e2e-api.mjs` を実行する。

## デプロイ

- 自宅 k3s クラスタ上のコンテナで動かす（Vercel は使わない。[ADR-0008](docs/adr/0008-run-on-k3s-instead-of-vercel.md)）。公開 URL は `admin.mh-api.com`
- `Dockerfile`（builder で `next build` と Go のビルド、runner は `node server.js`。port 3000）をビルドし、`.github/workflows/image.yml` が `main` への push で `ghcr.io/o-ga09/mh-api-admin:<sha>` を push して、infra リポジトリの `manifests/mh-api-admin/deployment.yaml` の image tag を更新する。ArgoCD が本番へ反映する
- 環境変数は infra の Deployment と SealedSecret `mh-api-admin-secret` で渡す（一覧は `.env.example` と [docs/02-spec.md](docs/02-spec.md) §7）。MySQL へはクラスタ内（`mysql.mysql.svc.cluster.local:3306`）から直接つなぐ

## マイグレーション

- MH-API 本体のスキーマは MH-API リポジトリが唯一の正。テストとローカル開発の DB は、このリポジトリのモデルに対する GORM の `AutoMigrate` で作る（`internal/testdb`。本番には実行しない）
- **本番のテーブルは MH-API リポジトリの PR で管理する**（このリポジトリにはマイグレーション用のコンテナ・Job はない）。マイグレーションの SQL・実行コマンドは持たない（テスト・ローカルは GORM の `AutoMigrate`）。GRANT の扱いは [docs/04-migrations.md](docs/04-migrations.md)、方針は [ADR-0007](docs/adr/0007-migration-policy.md)
- ローカル: `docker compose up -d && make dev-db`（`mh_local` と `mh_admin_local` を作る）、`make test`

## 構成

| パス | 内容 |
|---|---|
| `styles/tokens/*.css`, `styles/styles.css` | デザインシステム（TaviNikkiy）のトークン。`colors.css` のみ管理画面用の配色に差し替え |
| `app/(admin)/…` | サイドメニュー付きの各画面。`app/login` はシェルなし |
| `components/ui` | 共通コンポーネント（Button / Badge / Status / Card / Form / Table / Tabs / Dialog / FileDropzone など） |
| `components/layout` | アプリシェル、サイドメニュー、配色・テーマ切替 |
| `auth.ts`, `proxy.ts`, `lib/auth` | Auth.js（Google ログイン + 許可リスト）、全画面の保護（Next.js 16 の proxy）、操作者の取得 `requireOperator()` |
| `lib/api` | 管理 API の型付きクライアント `client.ts`（`AdminApiClient`。fetch。応答は `schemas.ts` の zod で検証し、形が違えば `ApiResponseError`）、ブラウザ向けの中継 `proxy.ts`（セッション検証 + HMAC 署名付き fetch `signed-request.ts`。Go の `internal/middleware` と同じ署名で、テストベクトルは `testdata/`）、エラーのユーザー向け変換 `errors.ts` |
| `lib/queries` | TanStack Query のフック（`useRecords` / `useRecord` / `useStagingList` / `useDecideStaging` など）。書き込み後は関連するクエリを無効化して取り直す |
| `lib/domain` | 画面の型 `types.ts` と項目定義 `schema.ts`（Go の `internal/model/definitions.go` と `schema.test.ts` で突き合わせる）、フォームの検証 `form.ts` |
| `mocks` | MSW のハンドラ（`handlers.ts`）と初期データ（`db.ts`）。`browser.ts` はブラウザの Service Worker（`public/mockServiceWorker.js`）用 |
| `components/views` | データを取得する画面本体（クライアントコンポーネント）。`app/(admin)/**/page.tsx` は params / searchParams を読んで渡すだけ |
| `app/api/proxy` | ブラウザ → 管理 API の中継（上記） |
| `cmd/mhdb-import`, `internal/mhdb` | MHDB Wilds の抽出データを、CSV 取り込み用の CSV にするコマンド（[docs/06-mhdb-import.md](docs/06-mhdb-import.md)。データ・CSV はコミットしない） |
| `internal/csvimport`, `components/views/CsvImportView.tsx` | CSV 取り込み（CSV を承認待ちへ登録し、ジョブ単位で一括承認。[docs/07-csv-import.md](docs/07-csv-import.md)） |

## 配色

配色は A（ニュートラル + ブルー系アクセント）に確定。`<html data-theme="light|dark">` で切り替え、選択はサイドメニュー下部の UI から行って `localStorage` に保存する（初期値は OS 設定）。

- 色は必ず `styles/tokens/colors.css` の CSS 変数経由で参照する（コンポーネントに色の直値を書かない）
- ステータス色（正常=緑 / 警告=アンバー / 異常=赤）は色だけに頼らず、アイコンとラベルを併記する

## コーディング方針（スタイリング）

- スタイルは **デザイントークン CSS（`styles/tokens/*.css`）+ CSS Modules**。**Tailwind は使わない**
- スタイルは CSS Modules（`*.module.css`）に置く。グローバル CSS は `styles/` のトークンとリセット程度に留める
- **`page.tsx`（と `loading.tsx` / `error.tsx`）には `className` も `style` も書かない。** 余白・並び・文字の補助色は `components/ui/Layout` の `Stack` / `Cluster` / `Grid` / `Text` を使い、画面固有の見た目は `components/` の部品に切り出して、その CSS Module に書く
- 値は `--space-*` / `--text-*` / `--radius-*` / `--color-*` などのトークンで指定し、直値を避ける（角丸・影・タイポグラフィ・モーションはデザインシステムのまま）
