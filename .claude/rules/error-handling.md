# エラーハンドリングルール

## Go（`internal/`）

- sentinel エラーは `internal/service/errors.go`（`ErrNotFound` / `ErrConflict` / `ErrUnavailable` / `ErrNoActor`）と、入力検証の `*service.ValidationError`（項目別の `model.FieldError`）・`*service.BadRequestError` を使う。新しい種別が要るときは同ファイルに追加する
- 下位層は原因を `fmt.Errorf("...: %w", err)` で文脈を足して返す。`errors.Is` / `errors.As` で判定でき、握りつぶさない
- HTTP ステータスへの変換は `internal/handler` の `ErrorHandler` に集約する（`ErrNotFound` → 404、`ErrConflict` → 409、`ErrUnavailable` → 503、`ValidationError` → 422、`BadRequestError` → 400 など）。ハンドラは `return err` するだけにし、個別に JSON を組み立てない
- 応答は OpenAPI の統一エラー形式（`docs/api/openapi.yaml` の `Error`）。内部エラーの詳細（SQL・スタック）をクライアントに返さない
- 同じエラーを複数箇所でログしない。ログは `ErrorHandler`（`slog`）で 1 回
- 入力検証は `model` / `Validator` で行い、ハンドラに `if x == ""` を散らさない
- 関数冒頭で早期 return する（ネストを深めない）

## フロントエンド

- API エラーは `lib/api/errors.ts` でユーザー向けの文言に変換し、ページ内に表示する（再読み込み付き）。422 は項目別にフォームへ出す
- 読み込み中・エラー・空状態を必ず実装する
