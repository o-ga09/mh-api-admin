# Context 伝搬方針

## 基本ルール

- `context.Context` は**必ず第一引数**。変数名は `ctx`
- `context.Background()` を関数の途中で作らない。`main` のみで使う
- テストでは **`t.Context()`** を使う（Go 1.21+）。`context.Background()` を test 内で作らない
- `context.TODO()` は使わない

```go
// 誤: 実装コードで context を自分で作る
func (s *userserver) FindByID(id string) error {
    ctx := context.Background()
    ...
}

// 正: Gin handler は c.Request.Context() を使う
func (s *userserver) FindByID(c *gin.Context) {
    ctx := c.Request.Context()
    ...
}

// 正: テストは t.Context() を使う
func TestFoo(t *testing.T) {
    ctx := t.Context()
    ...
}
```

## Context に格納する値

このプロジェクトで context に格納する値は `pkg/context/` で一元管理する。

| キー定数 | 型 | Get / Set 関数 | 格納タイミング |
|---|---|---|---|
| `config.CtxEnvKey` | `*config.Config` | `config.GetCtxEnv(ctx)` | 起動直後（`config.New`） |
| `Ctx.GinCtx` | `*gin.Context` | `Ctx.GetCtxGinCtx` / `SetCtxGinCtx` | リクエスト受信時（`errors.Make*Error` が参照） |
| `Ctx.USERID` | `string` | `Ctx.GetCtxFromUser` / `SetCtxFromUser` | 認証ミドルウェア |
| `Ctx.REQUESTID` | `string` | `Ctx.GetRequestID` / `SetRequestID` | リクエスト受信時 |
| `Ctx.DBKey` | `*gorm.DB` | `Ctx.GetDB` / `SetDB` | 起動時の DB、`RunInTx` 内ではトランザクションに差し替え |

**新しい値を context に格納したい場合は `pkg/context/` に追加する。**  
関数の引数で渡せるものは context に入れない。

## Get 関数の使い方

```go
// 正: pkg/config のヘルパーを使う
cfg := config.GetCtxEnv(ctx)

// 誤: ctx.Value を直接呼ぶ
cfg := ctx.Value("config").(*config.Config)
```

## キャンセルとタイムアウト

- HTTP handler では `c.Request.Context()` をそのまま使う（Gin がキャンセルを管理）
- 外部 API 呼び出しにはタイムアウトを付ける。`context.WithTimeout` は呼び出し元で行う

```go
callCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
defer cancel()
result, err := s.mapClient.Search(callCtx, query)
```

## Context の値を乱用しない

context はリクエストスコープの横断的関心事（Config・リクエスト ID・認証済みユーザー・DB セッション）のためだけに使う。  
ビジネスロジックのパラメータは引数で渡す。

```go
// 誤: ビジネスデータを context に入れる
ctx = context.WithValue(ctx, "userID", userID)

// 正: 引数で渡す
func (s *userserver) FindByID(ctx context.Context, userID string) (*User, error)
```
