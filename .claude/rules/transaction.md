# トランザクションルール

## 基本方針

- 複数テーブルへの書き込みを含む処理は `ITransactionManager.RunInTx` でラップする
- 読み取り専用（SELECT）や単一テーブルへの単発書き込みはトランザクション外でよい
- バリデーションと入力チェックはトランザクション開始前に完了させる
- R2 へのアップロードなど非トランザクショナルな外部処理はトランザクション外に置く

## 場所と構造

- `ITransactionManager` は `backend/internal/database/mysql/transaction.go` に定義されている
- 実装 `transactionManager` はステートレスで、`*gorm.DB` は ctx から取得する（`pkg/context` の `GetDB` / `SetDB`）。フィールドに持たない
- モックは `moq` 生成（`mysql/mock/transaction_manager_mock.go`）。手書きスタブ禁止
- トランザクション境界は **server 層（ハンドラ）** が持つ。`NewCostServer(rdb, txManager)` のようにコンストラクタで受け取る
- リポジトリは ctx 経由で自動的に同一トランザクションに参加する。リポジトリ内で `Begin` / `Transaction` を呼ばない

## 実装パターン

```go
// バリデーション（トランザクション外）
if err := req.Validate(); err != nil {
    errors.MakeBusinessError(ctx, err.Error())
    return
}

// 書き込み（トランザクション内）。必ず txCtx を渡す
err := s.txManager.RunInTx(ctx, func(txCtx context.Context) error {
    if err := s.rdb.Save(txCtx, cost); err != nil {
        return errors.Wrap(txCtx, err)
    }
    return s.rdb.SaveItems(txCtx, items)
})
if err != nil {
    errors.MakeSystemError(ctx, "費用の保存に失敗しました。")
    return
}
```

クロージャ外へ結果を持ち出すときは外側の変数に書き戻す。`fn` が error を返すとロールバック、nil でコミット。

## 禁止事項

- サービス・ハンドラから `gorm.DB.Transaction` / `Begin` を直接呼ばない
- トランザクション内で `ctx`（外側）を使わない。`txCtx` を使う
- バリデーションをトランザクション内に混在させない

## テスト

`ITransactionManagerMock` の `RunInTxFunc` で `fn(ctx)` をそのまま呼ぶ。DB 層のテストは実 MySQL（docker compose）で行う。
