// Package audit は書き込みの監査ログ（日時・操作者・対象テーブル・主キー・操作種別）を記録する。
// 差分は取らない（docs/02-spec.md §3.3）。
package audit

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/api/internal/model"
)

// Actor は操作者。Google ログインで検証済みの sub / email を Next.js が渡す。
type Actor struct {
	Sub   string
	Email string
}

type ctxKey struct{}

func WithActor(ctx context.Context, a Actor) context.Context {
	return context.WithValue(ctx, ctxKey{}, a)
}

func ActorFrom(ctx context.Context) (Actor, bool) {
	a, ok := ctx.Value(ctxKey{}).(Actor)
	return a, ok && a.Sub != ""
}

// Recorder は監査テーブルへ書く。呼び出し側のトランザクションの中で呼ぶこと
// （本番テーブルの更新と同時にコミットするため）。
type Recorder struct {
	Table string // 例: mh_admin.audit_log
}

func NewRecorder(adminSchema string) *Recorder {
	return &Recorder{Table: adminSchema + ".audit_log"}
}

func (r *Recorder) Record(tx *gorm.DB, actor Actor, table string, pk uint64, op string, stagingID *uint64) error {
	switch op {
	case model.OpCreate, model.OpUpdate, model.OpDelete:
	default:
		return fmt.Errorf("audit: invalid operation %q", op)
	}
	if actor.Sub == "" {
		return fmt.Errorf("audit: actor is required")
	}
	row := model.AuditLog{
		At:         time.Now().UTC(),
		ActorSub:   actor.Sub,
		ActorEmail: actor.Email,
		Table:      table,
		PrimaryKey: strconv.FormatUint(pk, 10),
		Operation:  op,
		StagingID:  stagingID,
	}
	return tx.Table(r.Table).Create(&row).Error
}
