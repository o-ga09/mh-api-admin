# フロントエンドルール

> 画面（`page.tsx` / `components/views`）の実装ルールは `screen-implementation.md` を参照。

## アーキテクチャ

Next.js 16（App Router）+ React 19 + TanStack Query + Auth.js + zod。スタイルは**デザイントークン CSS + CSS Modules（Tailwind は使わない）**。

```
app/(admin)/      サイドメニュー付きの各画面（page.tsx は薄く保つ）
app/login/        シェルなしのログイン
app/api/proxy/    ブラウザ → 管理 API の中継（セッション検証 + HMAC 署名）
components/ui/    共通部品（Button, Card, Table, Layout など。*.module.css を同置）
components/views/ データを取得する画面本体（クライアントコンポーネント）
components/layout アプリシェル・テーマ切替
lib/api/          AdminApiClient、署名、エラー変換、zod スキーマ
lib/queries/      TanStack Query のフック
lib/domain/       画面の型・項目定義・フォーム検証
mocks/            MSW ハンドラ
styles/tokens/    デザイントークン（colors.css など）
```

## コンポーネント設計

- `page.tsx` は params / searchParams を読んで `components/views/*` に渡すだけ。`'use client'` は必要最小限に留める
- 共通の見た目は `components/ui/` の部品を使い、バリエーションは props で切り替える

## データフェッチ

- 画面からの取得・更新は `lib/queries/*` のフック（`useRecords` / `useStagingList` など）経由。書き込み後は関連クエリを無効化する
- API クライアント（`lib/api/client.ts`）は同一オリジンの `/api/proxy/**` を呼ぶ。Go の管理 API を直接呼ばない。画面から `fetch` / `axios` を直接呼ばない
- 応答は `lib/api/schemas.ts` の zod で検証する。API の型は `docs/api/openapi.yaml` が正で、変えたら `schemas.ts` / `lib/domain` も合わせる

## バリデーション

- フォームの検証は `lib/domain/form.ts`（zod）に置き、画面に `if` で書かない。項目定義は Go の `internal/model/definitions.go` と `lib/domain/schema.test.ts` で突き合わせる

## 認証

- Auth.js（Google ログイン + 許可リスト）。全画面の保護は `proxy.ts`（Next.js 16 の proxy）で一元管理し、個々のページで `redirect` を書かない
- サーバー側で操作者が要るときは `requireOperator()`（`lib/auth`）を使う

## テスト

`testing.md` のフロントエンドの節を参照。

## 禁止事項

- Tailwind の導入・クラス名の直書き
- 署名シークレット（`AUTH_SHARED_SECRET`）や API の直接 URL をブラウザへ渡すこと
- `NODE_ENV=production` でモックを有効にすること（MSW は本番ビルドでは常に無効）
