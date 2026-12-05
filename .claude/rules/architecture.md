# アーキテクチャルール

Go の管理 API（`internal/`、Echo v5 + GORM）と Next.js 16 の管理画面（App Router）の 2 層構成。API 仕様は `docs/api/openapi.yaml`、設計判断は `docs/adr/` が正。

## Go のレイヤーと依存方向

```
httpapi → handler(Adapter / Validator) → service → repository → db
                                       ↘ staging / media / audit
model（型・項目定義・検証）は各層から参照される。model は他層を import しない
```

| パッケージ | 役割 |
|---|---|
| `internal/httpapi` | Echo のルーティング（`Server.Handler`）とハンドラ本体。`/api/admin/**` |
| `internal/handler` | Echo と `net/http` のアダプタ、バリデータ、エラー → HTTP ステータス変換 |
| `internal/middleware` | HMAC 署名検証などの認証ミドルウェア |
| `internal/service` | 業務ロジック（データ CRUD・監査一覧）。sentinel エラーは `service/errors.go` |
| `internal/repository` | GORM による読み書き。業務判断は持たない |
| `internal/staging` / `internal/media` / `internal/audit` | ステージング承認・R2 署名付き URL・監査ログ |
| `internal/model` | 型・項目定義（`definitions.go`）・検証 |
| `internal/config` / `internal/db` / `internal/app` | 環境変数・DB 接続・起動 |
| `internal/testdb` | テスト・ローカル用の DB 準備（AutoMigrate。本番には実行しない） |

- 循環 import 禁止。内側（`model`）は外側を知らない
- DB アクセスは `repository`（と、トランザクションを張る `service` / `staging`）に限る。ハンドラから直接 GORM を呼ばない
- 設定は `internal/config` で一元管理し、グローバル変数でインスタンスを共有しない（コンストラクタで依存を渡す）
- 本番のテーブル定義・マイグレーションは MH-API 本体のリポジトリが正（ADR-0007）。このリポジトリにマイグレーション SQL は置かない

## トランザクション

- 複数テーブルへの書き込み（例: 承認時の本番反映 + ステージング更新 + 監査ログ）は `Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {...})` の中で行う。クロージャ内は必ず `tx` を使う
- バリデーションと入力チェックはトランザクション開始前に済ませる。R2 など非トランザクショナルな外部処理は外に置く

## 依存注入

- 必須の依存はコンストラクタ引数で受け取り、メソッド内で nil ガードを書かない（`if s.repo == nil` のような防御的チェックは不要）

## フロントエンド

- `app/(admin)/**/page.tsx` は params / searchParams を読んで `components/views/*` に渡すだけ。データ取得は views 側のクライアントコンポーネントで TanStack Query のフック（`lib/queries/*`）経由
- ブラウザは Go の API を直接呼ばず、同一オリジンの `/api/proxy/**`（`lib/api/proxy.ts`）経由。署名シークレットはブラウザに渡さない
- 詳細は `frontend.md` / `screen-implementation.md`
