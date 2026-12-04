# パッケージ分割ルール

## 命名規則

- パッケージ名はディレクトリ名と一致させる（`internal/domain/user/` → `package user`）
- パッケージ名は単数形・小文字・短く（`users` でなく `user`）
- alias は衝突回避にのみ使う
- 真偽値を返すメソッドは `Can~` で始めない。`Readable()` / `Writable()` / `Removable()` のように形容詞（`-able` など）や状態で表す（`CanRead` → `Readable`）。`Is~` / `Has~` は状態の問い合わせに使ってよい

## ディレクトリと役割

```
internal/
├── domain/<name>/         # ドメインエンティティ + インターフェース定義
│   ├── entity.go          # 型定義・インターフェース・go:generate コメント
│   ├── <name>.go          # ドメインメソッド
│   └── mock/              # moq 自動生成モック
├── server/                # Gin ハンドラ（1ファイル=1リソース）
│   ├── request/           # リクエスト型
│   ├── response/          # レスポンス型
│   ├── server.go          # サーバー起動・依存注入
│   └── route.go           # ルーティング定義
├── database/
│   └── mysql/             # GORM リポジトリ（1ファイル=1ドメイン）+ ITransactionManager（transaction.go）+ mock/
├── external/
│   └── resend/            # 招待メール送信などの外部 API クライアント
└── storage/               # Cloudflare R2 クライアント

pkg/
├── config/                # 環境変数（Config 構造体、caarlos0/env）
├── context/               # Context ヘルパー（Get/Set 系）
├── errors/                # エラー型・Make*Error / Wrap（morikuni/failure ベース）
├── logger/                # ロガー（Cloud Logging）
├── trace/                 # OpenTelemetry トレース
├── testutil/              # テスト用ユーティリティ
└── ...                    # その他ユーティリティ（ulid, uuid, ptr など）
```

## ファイル分割の基準

- 1 ファイルが 300 行を超えたら分割を検討する
- server ハンドラは **1 リソース = 1 ファイル**（例: `user.go`, `travel.go`, `cost.go`）
- mysql リポジトリは **1 ドメイン = 1 ファイル**（例: `user.go`, `travel.go`）

## 新しいパッケージを作るとき

以下の順序で判断する:

1. 既存パッケージに追加できないか検討する
2. ドメインロジックなら `internal/domain/<name>/` に新ドメインを作る
3. 外部 API クライアントなら `internal/external/<name>/` に追加する
4. 汎用ユーティリティなら `pkg/<name>/` に置く
5. `cmd/` 配下は main パッケージのみ。ロジックを書かない

## 禁止パターン

- `utils/`, `helpers/`, `common/` のような曖昧なパッケージ名は作らない
- 循環 import 禁止（ビルドエラーになる）
- グローバル変数でインスタンスを共有しない。コンストラクタで依存注入する
- `init()` 関数の使用禁止

## interface の置き場所

- インターフェースは **domain 層**に定義する（`entity.go` 内の `IXxxRepository`）
- `mock/` サブパッケージのモックは `moq` で自動生成する

```go
// 正: domain 層にインターフェースを定義し、server から使う
// internal/domain/user/entity.go
//go:generate moq -out mock/user_repository_mock.go -pkg moq . IUserRepository
type IUserRepository interface {
    Get(ctx context.Context, u *User) (*User, error)
    Save(ctx context.Context, u *User) (*User, error)
}
```
