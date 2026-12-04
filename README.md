# mh-api-admin

MH-API 管理画面（個人用）。設計は [docs/](docs/README.md) を参照。API 仕様（OpenAPI）は [公開ドキュメント](https://o-ga09.github.io/mh-api-admin/)（`main` へのマージ後に GitHub Pages で公開）。

> 現状: Google ログイン + 許可リストの認証（Auth.js）と、管理 API への署名付きリクエストの共通ヘルパーまで。画面のデータはまだ固定のモックで、R2・Vertex AI・k8s には接続しない。

## 開発

```sh
npm install
npm run dev          # http://localhost:3000
npm run lint
npm run build
npm test              # 署名・許可リスト・ルート保護の単体テスト（Go 側は go test ./internal/middleware）
node scripts/check-contrast.mjs        # ライト/ダークの文字コントラスト(WCAG AA 4.5:1)を検証
node scripts/screenshots.mjs           # AUTH_SECRET と ALLOWED_SUBS=screenshot-owner を付けた dev サーバー(-p 3100)を起動した状態で docs/screenshots/ に出力
```

画面確認用に、各一覧・ダッシュボード・ヘルス等は `?state=loading|empty|error` で読み込み中・空・エラーの見た目を確認できる（モック専用。`lib/data/mock-state.ts` ごと実 API 差し替え時に削除）。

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
| `lib/api` | 管理 API への HMAC 署名付き fetch `signedFetch()`（Go の `internal/middleware` と同じ署名。テストベクトルは `testdata/`） |
| `lib/data` | **データ取得の唯一の入口**。いまはモック。Go + GORM の API に差し替えるときはここだけを変える |

## 配色

配色は A（ニュートラル + ブルー系アクセント）に確定。`<html data-theme="light|dark">` で切り替え、選択はサイドメニュー下部の UI から行って `localStorage` に保存する（初期値は OS 設定）。

- 色は必ず `styles/tokens/colors.css` の CSS 変数経由で参照する（コンポーネントに色の直値を書かない）
- ステータス色（正常=緑 / 警告=アンバー / 異常=赤）は色だけに頼らず、アイコンとラベルを併記する

## コーディング方針（スタイリング）

- スタイルは **デザイントークン CSS（`styles/tokens/*.css`）+ CSS Modules**。**Tailwind は使わない**
- スタイルは CSS Modules（`*.module.css`）に置く。グローバル CSS は `styles/` のトークンとリセット程度に留める
- **`page.tsx`（と `loading.tsx` / `error.tsx`）には `className` も `style` も書かない。** 余白・並び・文字の補助色は `components/ui/Layout` の `Stack` / `Cluster` / `Grid` / `Text` を使い、画面固有の見た目は `components/` の部品に切り出して、その CSS Module に書く
- 値は `--space-*` / `--text-*` / `--radius-*` / `--color-*` などのトークンで指定し、直値を避ける（角丸・影・タイポグラフィ・モーションはデザインシステムのまま）
