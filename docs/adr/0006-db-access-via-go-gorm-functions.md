---
status: "accepted"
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

- 構成は「Next.js = UI、DB アクセス = Go の関数」。Go の関数は Vercel の API Route 相当の関数として動かす想定
- Go の関数では、Read 用・Write 用の接続を分ける（[ADR-0003](0003-direct-production-mysql-access.md)）。書き込みの認可（許可リストの検証）は Go の関数側でも行い、UI 側の検証だけに頼らない
- 監査ログの記録（[02-spec.md](../02-spec.md) §3.2）も Go の関数で行う
- **Vercel の Go ランタイムの実行形態（`api/` 配下の Go 関数など）、実行時間の上限、サーバーレスでの DB 接続管理は確認済みの事実として扱わない。実装前に Vercel の公式ドキュメントで確認する**（[実装前チェックリスト](../03-pre-implementation-checklist.md)）。確認の結果によっては、この ADR を見直す

### Consequences

* Good, because MH-API 本体の Go のモデル・規約と揃えやすい
* Good, because DB 資格情報が Next.js の UI コードに現れない
* Bad, because TypeScript と Go の2言語構成になり、UI と API の型の共有に手間がかかる（OpenAPI などでの型生成は実装時に検討）
* Bad, because サーバーレス関数ごとの DB 接続の増加・コールドスタートが、クラスタ内 MySQL の接続数に影響しうる（実装前チェックリストで確認）

### Confirmation

資格情報が Next.js のクライアント向けバンドルに含まれないことと、Go の関数が未認証の呼び出しを拒否することを確認する。

## Pros and Cons of the Options

### Go + GORM の関数

* Good, because 本体と流儀が揃う
* Bad, because 2言語構成、Vercel の Go ランタイムの制約が未確認

### TypeScript の ORM（Next.js から直接）

* Good, because 1言語で完結し、型を共有しやすい
* Bad, because 本体（Go）とモデル定義が二重になる。オーナーの方針（Go + GORM）と異なる

### `mysql2` などのドライバ直接

* Good, because 依存が少ない
* Bad, because クエリ・マッピングを手書きする量が多い

## More Information

- [ADR-0003](0003-direct-production-mysql-access.md)
- 2026-12-03 追記: 本番 DB は TiDB ではなくクラスタ内 MySQL と訂正された（[ADR-0003](0003-direct-production-mysql-access.md)）。GORM は MySQL ドライバを使う。Vercel の関数から MySQL（TCP）へ Cloudflare Tunnel 経由でつなげるかは、[実装前チェックリスト](../03-pre-implementation-checklist.md) で確認し、結果次第でこの ADR も見直す
