# エラーハンドリングルール

## 基本原則

エラーは `backend/pkg/errors`（`github.com/o-ga09/tavinikkiy/pkg/errors`）経由で扱う。`failure`（`github.com/morikuni/failure/v2`）をラップしたパッケージで、`failure` を直接 import するのは `pkg/errors` のみ。

- 標準 `errors.New` / `fmt.Errorf` を実装コードで新たに増やさない。sentinel は `pkg/errors/errors.go` に定義済みのものを使う（新規は同ファイルに追加）
- HTTP ハンドラのエラーは **`errors.Make*Error(ctx, msg)` で Gin の context にセットして `return`** する（これらは値を返さない）
- 下位レイヤー（database/mysql など）はエラーを `errors.Wrap(ctx, err)` で包んで返す

## エラー種別と生成関数

| 状況 | 関数 | ErrCode |
|---|---|---|
| 認証失敗（トークン無効など） | `errors.MakeAuthorizationError(ctx, msg)` | `unauthorized`（401） |
| 認可失敗（権限不足） | `errors.MakeAuthorizedError(ctx, msg)` | `forbidden`（403） |
| リソース未発見 | `errors.MakeNotFoundError(ctx, msg)` | `not found`（404） |
| 競合（重複登録など） | `errors.MakeConflictError(ctx, msg)` | `conflict`（409） |
| バリデーション違反・業務ルール違反 | `errors.MakeBusinessError(ctx, msg)` | `business error` |
| 予期しない内部エラー | `errors.MakeSystemError(ctx, msg)` | `critical error`（500） |

`Make*Error` は内部で Gin の `c.Error()` と `c.Abort()` を呼び、ログ（`logger.Warn`）と callStack も出力する。**呼び出し側で同じエラーを重複ログしない。**

## 実装パターン

```go
// ハンドラ（internal/server）
res, err := s.rdb.FindByID(ctx, id)
if err != nil {
    if errors.Is(err, errors.ErrRecordNotFound) {
        errors.MakeNotFoundError(ctx, "指定された旅行記録が見つかりません。")
        return
    }
    errors.MakeSystemError(ctx, "旅行情報の取得に失敗しました。")
    return
}

// リポジトリ（internal/database/mysql）: 外部エラーはラップして返す
if err := db.WithContext(ctx).First(&m, "id = ?", id).Error; err != nil {
    return nil, errors.Wrap(ctx, err)
}
```

- 一度ラップしたエラーは再ラップしない（`errors.IsWrapped(err)` で確認）
- 種別判定は `errors.Is(err, target)`、HTTP への変換用コードは `errors.GetCode(err)` / `errors.GetMessage(err)` を使う
- ドメイン層のバリデーションは sentinel（`ErrInvalidUserID` など）を返し、ハンドラが `MakeBusinessError` に変換する

## ログ

追加のコンテキスト（user_id など）が必要なときだけ `logger.Warn(ctx, msg, slog.String(...))` で補足する。

## nil チェック

関数冒頭で早期 return する（ネストを深めない）。
