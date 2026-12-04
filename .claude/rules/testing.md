# テストルール

## ファイル配置

- テストファイルは実装ファイルと同一パッケージ・同一ディレクトリに置く（`foo.go` → `foo_test.go`）
- ブラックボックステストが必要な場合のみ `package xxx_test` を使う（通常は同一パッケージ）

## テストの書き方

- テーブル駆動テスト（`[]struct{ name, input, want }`）を基本形とする
- サブテストは `t.Run` で命名する。サブテスト名（`t.Run` の第1引数・テーブルの `name`）は日本語可
- **テスト関数名（`func TestXxx`）に日本語を含めない。** 英語（ASCII）のみで `Test<対象>_<条件・期待>` の形にする。日本語で説明したい場合はサブテスト名かコメントに書く
- HTTP handler のテストは `net/http/httptest` + `gin.New()` で実際のルーターを立てる

```go
func TestTravelServer_FindByID(t *testing.T) {
    tests := []struct {
        name       string
        input      string
        mock       mockReturn
        wantStatus int
    }{
        {"正常取得", "valid-id", mockReturn{travel: testData}, http.StatusOK},
        {"未存在", "unknown-id", mockReturn{err: ErrNotFound}, http.StatusNotFound},
    }
    for _, tc := range tests {
        t.Run(tc.name, func(t *testing.T) {
            w := httptest.NewRecorder()
            c, _ := gin.CreateTestContext(w)
            // ...
            assert.Equal(t, tc.wantStatus, w.Code)
        })
    }
}
```

```go
// 誤: テスト関数名に日本語を含める
func TestTravelRepository_Create_ownerを同行者に登録する(t *testing.T) { ... }

// 正: 関数名は英語、日本語はサブテスト名へ
func TestTravelRepository_Create_RegistersOwnerAsMember(t *testing.T) {
    t.Run("ownerが同行者として登録される", func(t *testing.T) { ... })
}
```

## モック方針

- **DB は実 DB を使う**（`docker compose up -d` で起動した MySQL）。DB のモック禁止
- **外部 API**（Resend など）はインターフェースモックを使う
- モックは `internal/domain/<ドメイン>/mock/` に置く（`moq` で生成）
- ストレージ（Cloudflare R2）のモックは `internal/storage/mock/`、`ITransactionManager` のモックは `internal/database/mysql/mock/` を使う
- モックの再生成は `backend/` で `make generate`
- **テスト内にモック・スタブをローカル実装しない**。必ずインターフェースから `moq` で自動生成したものを使う

```go
// 生成コマンド例（entity.go の go:generate コメントから）
//go:generate moq -out mock/travel_repository_mock.go -pkg moq . TravelRepository
```

```go
// 誤: テスト内にインラインでスタブを定義する
type stubRepo struct{}
func (s *stubRepo) Get(ctx context.Context, t *Travel) (*Travel, error) { return nil, nil }

// 正: moq 生成のモックを使う
mock := &moq.TravelRepositoryMock{
    GetFunc: func(ctx context.Context, t *travel.Travel) (*travel.Travel, error) {
        return testData, nil
    },
}
```

## 禁止事項

- `time.Sleep` をテスト内で使わない
- テストで外部ネットワークにアクセスしない（CI が壊れる）
- `os.Exit` を呼ぶコードはテストできないため、`main` 以外では使わない

## カバレッジ

- `go test ./... -coverprofile=coverage.out` でカバレッジを計測する
- `domain/` のビジネスロジックは 80% 以上を目標とする
