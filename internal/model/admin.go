package model

import "time"

// 操作種別。
const (
	OpCreate = "create"
	OpUpdate = "update"
	OpDelete = "delete"
)

// ステージングの状態（docs/02-spec.md §4）。承認は本番反映と同じトランザクションで確定するため、
// approved は経由せず pending から registered へ直接遷移する。
const (
	StagingPending    = "pending"
	StagingRegistered = "registered"
	StagingRejected   = "rejected"
)

// AuditLog は書き込みの監査ログ（最低限。差分は持たない）。管理画面専用スキーマにある。
type AuditLog struct {
	ID         uint64    `gorm:"column:id;primaryKey;autoIncrement"`
	At         time.Time `gorm:"column:at"`
	ActorSub   string    `gorm:"column:actor_sub"`
	ActorEmail string    `gorm:"column:actor_email"`
	Table      string    `gorm:"column:table_name"`
	PrimaryKey string    `gorm:"column:primary_key"`
	Operation  string    `gorm:"column:operation"`
	StagingID  *uint64   `gorm:"column:staging_id"` // 承認による書き込みのとき、元のステージング行
}

func (AuditLog) TableName() string { return "audit_log" }

// StagingItem は抽出結果の候補 1 件。承認されるまで本番テーブルには入らない。
type StagingItem struct {
	ID               uint64     `gorm:"column:id;primaryKey;autoIncrement"`
	JobID            string     `gorm:"column:job_id"`
	Resource         string     `gorm:"column:resource"`
	Operation        string     `gorm:"column:operation"` // create / update
	TargetID         *uint64    `gorm:"column:target_id"` // update のとき対象行の id
	Extracted        string     `gorm:"column:extracted"` // 抽出した JSON（API 名のオブジェクト）
	Corrected        *string    `gorm:"column:corrected"` // 修正後の JSON。あれば反映時はこちらを使う
	ValidationErrors *string    `gorm:"column:validation_errors"`
	Status           string     `gorm:"column:status"`
	RejectReason     *string    `gorm:"column:reject_reason"`
	ReviewedBySub    *string    `gorm:"column:reviewed_by_sub"`
	ReviewedByEmail  *string    `gorm:"column:reviewed_by_email"`
	ReviewedAt       *time.Time `gorm:"column:reviewed_at"`
	AppliedID        *uint64    `gorm:"column:applied_id"` // 反映した本番行の id
	CreatedAt        time.Time  `gorm:"column:created_at"`
	UpdatedAt        time.Time  `gorm:"column:updated_at"`
}

func (StagingItem) TableName() string { return "staging_item" }

// Payload は反映に使う JSON（修正後があればそれ）。
func (s *StagingItem) Payload() string {
	if s.Corrected != nil && *s.Corrected != "" {
		return *s.Corrected
	}
	return s.Extracted
}

// Record は本番テーブルの 1 行。Values のキーは API 名。
type Record struct {
	ID        uint64         `json:"id"`
	Values    map[string]any `json:"values"`
	CreatedAt *time.Time     `json:"createdAt"`
	UpdatedAt *time.Time     `json:"updatedAt"`
	DeletedAt *time.Time     `json:"deletedAt"`
}
