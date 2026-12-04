# アーキテクチャルール

## レイヤー構成と依存方向

依存は必ず内側に向ける。外側のレイヤーが内側を知る。内側は外側を知らない。

```
server → domain
server → database/mysql  (直接 DB にアクセスする)
database/mysql → domain  (ドメイン型を使うが、ドメインロジックを持たない)
```

- `domain/` は `server/`, `database/` を import しない
- `database/mysql/` はビジネスロジックを持たない（データの読み書きのみ）

## ドメイン層のルール

- エンティティは `internal/domain/<ドメイン名>/entity.go` に置く
- バリデーションロジックはドメイン層のメソッドとして実装する
- ドメイン間の依存は最小限にする。循環 import 禁止

```go
// 正: ドメイン型のメソッドとしてバリデーション
func (u *User) Validate() error { ... }

// 誤: handler 層でバリデーション
if user.UserID == "" { ... }
```

## データベース層のルール

- DB アクセスは `internal/database/mysql/` 配下のリポジトリ経由のみ
- 各ドメインの CRUD は個別ファイルに分離する（例: `user.go`, `travel.go`）
- 外部 API クライアント（Resend など）は `internal/external/` に置き、インターフェース越しに呼ぶ
- ストレージ（Cloudflare R2）は `internal/storage/` に置く

## 設定・初期化のルール

- 環境変数は `pkg/config/config.go` の `Config` 構造体で一元管理する（`caarlos0/env`）
- `Config` は起動時に context に格納し、`config.GetCtxEnv(ctx)` で取得する
- DB クライアントはコンストラクタで直接注入する（`mysql.NewUserDB()` など）

## 依存注入のルール

コンストラクタで受け取った依存はメソッド内で nil チェックしない。

```go
// 誤: メソッド内に nil ガードを書く
func (s *travelserver) FindByID(c *gin.Context) {
    if s.rdb == nil {
        return
    }
    ...
}

// 正: コンストラクタで依存を受け取り、メソッドはそのまま使う
func (s *travelserver) FindByID(c *gin.Context) {
    res, err := s.rdb.Get(ctx, id)
    ...
}
```

- `if h.repo != nil`, `if h.client != nil` のような防御的チェックを実装メソッドに書かない
- 必須の依存はコンストラクタ引数で明示し、nil を渡せないようにする
- テスト用モックはインターフェースから `moq` で自動生成したものを使う
