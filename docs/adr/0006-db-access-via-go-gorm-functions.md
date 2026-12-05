---
status: "accepted (Vercel 前提の部分は ADR-0008 が置き換え)"
date: 2026-12-03
decision-makers: o-ga09
---

# DB アクセスは Go + GORM の関数で行い、Next.js は UI に徹する

## Context and Problem Statement

管理画面は本番のクラスタ内 MySQL を読み書きする（[ADR-0003](0003-direct-production-mysql-access.md)）。DB クライアント（ORM）を何にするか、また Next.js（TypeScript）側から直接 DB を触るか。MH-API 本体は Go で書かれており、既存のドメイン構造・テーブル定義（GORM 由来の `created_at` / `updated_at` / `deleted_at` を持つ）と揃えたい。

## Decision Drivers

* MH-API 本体（Go）と同じ言語・同じ DB モデルの考え方で扱いたい
* DB の資格情報を、UI を描画する Next.js のコードから切り離したい
* Vercel にデプロイする構成（[ADR-0001](0001-nextjs-16-5-on-vercel-private.md)）のまま実現したい

## Considered Options

* Go + GORM の関数で DB アクセスを行い、Next.js は UI を担当する
* Next.js（Server Component / Server Action）から TypeScript の ORM（Drizzle / Prisma / Kysely など）で直接アクセスする
* `mysql2` などのドライバを直接使う

## Decision Outcome

Chosen option: "Go + GORM の関数で DB アクセスを行い、Next.js は UI を担当する", because MH-API 本体と同じ言語・同じ ORM の流儀で扱え、DB 資格情報を Go の関数側に閉じ込められるから（オーナー承認 2026-12-03）。

- 構成は「Next.js = UI、DB アクセス = Go」。Go は、Next.js 16.5 の実験機能 **Go Route Handlers（`route.go`）** として、同じ Next.js アプリの `app/api/admin/**/route.go` に置く（オーナー指示 2026-12-03）。`route.go` は `net/http` の `GET` / `POST` などの関数を宣言するだけの薄い入口で、ロジックは同じリポジトリの Go パッケージ（`internal/`）にある
- **実験機能であること**: 公式ドキュメント（[route.go](https://nextjs.org/docs/app/api-reference/file-conventions/route-go)）に「実験的で変更されうる、本番利用は推奨しない」とある。`experimental.goRoutes: true` が必要で、Turbopack 必須（Webpack 不可）、`next dev` / `next build` に Go 1.24 以上が要る。常に動的実行で、ISR や `output: 'export'` は使えない。`next build` は全 `route.go` を 1 つの Go 実行ファイルにまとめ、CGO は無効
- **セルフホスト（クラスタ内）は記事上可能**: `next start` と `output: 'standalone'` で動作し、実行時に Go ツールチェーンは不要（[Native Languages in Next.js](https://nextjs.org/blog/native-languages-in-nextjs)）。クラスタ内に Next.js を置く構成なら、MySQL へ同じクラスタ内から直接つなげる
- **Vercel 上での動作は未確認**: 上の記事は、ホスティング側の対応を Adapters API で設計中で、ネイティブランタイム向けの API は未決定（`route.go` が stable になる前に確定する）としている。Vercel が `route.go` を実行できるかは、公式記事・ドキュメントから確認できていない。確認項目は [実装前チェックリスト](../03-pre-implementation-checklist.md) に置いた。結果次第で、**Vercel で `route.go` が動かない場合は、Next.js アプリごと自宅クラスタ（`next start` / `output: 'standalone'`）に置く**（Go の単体サーバーは別に作らない）
- **単体の Go サーバー（`cmd/server`）は持たない**（オーナー指示 2026-12-03）: 入口は `route.go` だけにして、ハンドラの実体は `internal/httpapi` の 1 か所に置く。Vercel で `route.go` が動かない場合や、実験機能の不具合・仕様変更を避けたい場合は、Go の入口を別に作るのではなく、Next.js アプリごとクラスタ内に置く（セルフホストは記事上可能）
- **ルーティングは Next.js のファイルルーティング、Echo v5 は HTTP 境界で薄く使う**（オーナー指示 2026-12-03）: URL は `route.go` の置き場所で決め（動的セグメントは `[type]` / `[id]`）、Echo のルーター（`e.GET` など）は使わない。Echo v5（`github.com/labstack/echo/v5`）は共通パッケージ（`internal/handler`、`internal/middleware`）のアダプタとして、リクエストの束縛（`c.Bind`）、検証（`c.Validate` = go-playground/validator）、統一エラー応答（`HTTPErrorHandler`）、ミドルウェア（リクエスト ID・復旧・ログ・本文サイズ制限・認証）にだけ使う。サービス層は `context.Context` と純粋な型だけで呼び、Echo に依存しない。各 `route.go` は `admin.Handle(admin.<Handler>, "type", "id")` で共通のミドルウェアを適用するだけ
- **Go のバージョン**: Echo v5 が Go 1.26 以上を要求するため、`go.mod` は `go 1.26.0`。Next.js の要件（1.24 以上）より高く、`next dev` / `next build` を動かす環境（ローカル・CI・ホスティング）に Go 1.26 以上が要る
- **2026-12-04 変更（オーナー指示）**: Vercel の Hobby プランは 1 デプロイ 12 Function までで、`route.go` を 11 本置くと超えたため、`app/api/admin/[...path]/route.go` の 1 つのキャッチオールにまとめ、振り分けは Echo v5 のルーター（`Server.Handler`）で行った。
- **2026-12-05 変更（オーナー指示、Issue #29）**: 本番を Vercel ではなく自宅 k3s のコンテナで動かすようにしたため、Vercel の Function 数の制限は無くなった。上のキャッチオールをやめ、「ルーティングは Next.js のファイルルーティング、Echo v5 は HTTP 境界で薄く使う」に戻した。`route.go` はエンドポイントごと（`app/api/admin/{health,resources,audit,data/[type],data/[type]/[id],staging,staging/[id],staging/[id]/approve,staging/[id]/reject,media/upload-url,media/[id]/url}/route.go`）に置き、動的セグメントは `[type]` / `[id]` のまま使う（値は `r.PathValue` から `Handle` が Echo の `c.Param` へ渡す）。ブラウザ向けの中継 `/api/proxy/**` も同じ構成（`[...path]` をやめ、エンドポイントごとの `route.ts`）。`Server.Routes()` の表と OpenAPI を、配置の検査テストで突き合わせる。
- 呼び出し元の識別: `route.go` の URL（`/api/admin/...`）は Next.js のサーバーが公開するため、UI のサーバー側（ブラウザ向けの中継 Route Handler `/api/proxy/**`。画面は TanStack Query でここを呼び、中継がセッションの操作者を検証する）が、Google ログインで検証した結果を共有シークレットの HMAC 署名ヘッダーで付けて呼ぶ。署名と許可リストの検査は Go 側でも行う。ブラウザからは署名できない（シークレットを持たない）ので、未署名の呼び出しはすべて 401 になる
- Go の関数では、Read 用・Write 用の接続を分ける（[ADR-0003](0003-direct-production-mysql-access.md)）。書き込みの認可（許可リストの検証）は Go の関数側でも行い、UI 側の検証だけに頼らない
- 監査ログの記録（[02-spec.md](../02-spec.md) §3.2）も Go の関数で行う
- **Vercel 上での `route.go` の対応、実行時間の上限、サーバーレスでの DB 接続管理は、確認済みの事実として扱わない。実装前に公式ドキュメントで確認する**（[実装前チェックリスト](../03-pre-implementation-checklist.md)）。確認の結果によっては、この ADR を見直す

### Consequences

* Good, because MH-API 本体の Go のモデル・規約と揃えやすい
* Good, because DB 資格情報が Next.js の UI コードに現れない
* Bad, because TypeScript と Go の2言語構成になり、UI と API の型の共有に手間がかかる（OpenAPI などでの型生成は実装時に検討）
* Bad, because `route.go` は実験機能で、仕様変更・不具合のリスクがある。Vercel 上で動くかは未確認
* Bad, because サーバーレス関数ごとの DB 接続の増加・コールドスタートが、クラスタ内 MySQL の接続数に影響しうる（実装前チェックリストで確認）

### Confirmation

資格情報が Next.js のクライアント向けバンドルに含まれないことと、`route.go` が未認証（未署名・許可リスト外）の呼び出しを拒否することを確認する。`next build` で `route.go` がビルドされ、`next start` と `next dev` で応答することを確認した（2026-12-03、Next.js 16.5.0、ローカルの MySQL 8.0.28）。

## Pros and Cons of the Options

### Go + GORM の関数

* Good, because 本体と流儀が揃う
* Bad, because 2言語構成。`route.go` は実験機能で、Vercel 上の対応が未確認

### TypeScript の ORM（Next.js から直接）

* Good, because 1言語で完結し、型を共有しやすい
* Bad, because 本体（Go）とモデル定義が二重になる。オーナーの方針（Go + GORM）と異なる

### `mysql2` などのドライバ直接

* Good, because 依存が少ない
* Bad, because クエリ・マッピングを手書きする量が多い

## More Information

- [ADR-0003](0003-direct-production-mysql-access.md)
- 2026-12-03 追記: 本番 DB は TiDB ではなくクラスタ内 MySQL と訂正された（[ADR-0003](0003-direct-production-mysql-access.md)）。GORM は MySQL ドライバを使う。Vercel の関数から MySQL（TCP）へ Cloudflare Tunnel 経由でつなげるかは、[実装前チェックリスト](../03-pre-implementation-checklist.md) で確認し、結果次第でこの ADR も見直す
- 2026-12-03 追記（route.go）: 当初の「Vercel の API Route 相当の Go 関数」を、Next.js 16.5 の Go Route Handlers（`route.go`）に置き換えた。理由と制約は上の Decision Outcome を参照
- 2026-12-05: Vercel 上での `route.go` の対応・実行時間・サーバーレスでの DB 接続管理の確認項目は、Vercel をやめて Next.js アプリごと自宅 k3s クラスタで動かすことにしたため（[ADR-0008](0008-run-on-k3s-instead-of-vercel.md)）、不要になった。Go の入口が `route.go`（エンドポイントごと）のみ、ハンドラの実体は `internal/httpapi`、署名と許可リストの検査は Go 側でも行う、という構成は維持する。キャッチオール 1 本にまとめた理由（Vercel の Function 数の上限）はなくなった。キャッチオールをやめて静的ルートに戻すことは Issue #29 で実施した（上の 2026-12-05 変更）。Dockerfile は Go 1.26 の builder で `next build` し、standalone で実行する（実行時に Go は不要）
