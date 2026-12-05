# Context 伝搬方針

## 基本ルール

- `context.Context` は**必ず第一引数**。変数名は `ctx`
- `context.Background()` を関数の途中で作らない。`main` / 起動処理のみで使う
- テストでは **`t.Context()`** を使う。`context.Background()` を test 内で作らない
- `context.TODO()` は使わない
- HTTP ハンドラは受け取ったリクエストの context（Echo なら `c.Request().Context()`）をそのまま下位に渡す。キャンセルはサーバーが管理する

## Context に格納する値

リクエストスコープの横断的関心事（認証済みの操作者など）だけを入れる。ビジネスのパラメータは引数で渡す。キーは専用の型で定義し、Get / Set のヘルパー経由で読み書きする（`ctx.Value("userID")` のような直接参照・文字列キーは禁止）。操作者は `internal/middleware` が `audit.WithActor` で格納し、service / staging / media は取り出せなければ `service.ErrNoActor` を返す。

## タイムアウト

外部 API・R2 呼び出しにはタイムアウトを付ける。`context.WithTimeout` は呼び出し元で行い、`defer cancel()` する。
