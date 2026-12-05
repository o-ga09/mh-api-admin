package service

import (
	"errors"
	"fmt"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

var (
	// ErrNotFound は対象の行がない（または論理削除済み）。
	ErrNotFound = errors.New("not found")
	// ErrConflict は現在の状態では実行できない操作（承認済みのステージングを再承認するなど）。
	ErrConflict = errors.New("conflict")
	// ErrUnavailable は設定が無いなどで、機能が使えない（R2 が未設定のときの素材 API）。
	ErrUnavailable = errors.New("service unavailable")
	// ErrNoActor は操作者が文脈にない。認証ミドルウェアを通っていない呼び出し。
	ErrNoActor = errors.New("actor is required")
)

// ValidationError は入力の検証エラー。
type ValidationError struct {
	Fields []model.FieldError
}

func (e *ValidationError) Error() string {
	if len(e.Fields) == 0 {
		return "validation failed"
	}
	return fmt.Sprintf("validation failed: %s: %s", e.Fields[0].Field, e.Fields[0].Message)
}

// BadRequestError は検索条件など、入力の形そのものが不正。
type BadRequestError struct{ Message string }

func (e *BadRequestError) Error() string { return e.Message }

func invalid(field, msg string) *ValidationError {
	return &ValidationError{Fields: []model.FieldError{{Field: field, Message: msg}}}
}

// ErrRateLimited は 1 日あたりの上限に達していて、今は実行できない（抽出ジョブの作成・再試行）。HTTP では 429。
var ErrRateLimited = errors.New("rate limited")
