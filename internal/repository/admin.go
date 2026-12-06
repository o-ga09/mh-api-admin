package repository

import (
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

// Audit は監査ログの参照。書き込みは audit.Recorder が行う。
type Audit struct {
	Table string // 例: mh_admin.audit_log
}

type AuditQuery struct {
	Table     string
	Operation string
	Actor     string // sub または email の完全一致
	From, To  *time.Time
	Page      int
	PageSize  int
}

// List は新しい順に返す。
func (a Audit) List(db *gorm.DB, q AuditQuery) ([]model.AuditLog, int64, error) {
	lq := ListQuery{Page: q.Page, PageSize: q.PageSize}.normalized()
	tx := db.Table(a.Table)
	if q.Table != "" {
		tx = tx.Where("table_name = ?", q.Table)
	}
	if q.Operation != "" {
		tx = tx.Where("operation = ?", q.Operation)
	}
	if q.Actor != "" {
		tx = tx.Where("(actor_sub = ? OR actor_email = ?)", q.Actor, q.Actor)
	}
	if q.From != nil {
		tx = tx.Where("`at` >= ?", *q.From)
	}
	if q.To != nil {
		tx = tx.Where("`at` < ?", *q.To)
	}
	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []model.AuditLog
	err := tx.Order("`at` DESC, id DESC").Limit(lq.PageSize).Offset((lq.Page - 1) * lq.PageSize).Find(&rows).Error
	return rows, total, err
}

// Staging はステージング（抽出結果の候補）の保存。
type Staging struct {
	Table string // 例: mh_admin.staging_item
}

type StagingQuery struct {
	Status   string
	Resource string
	JobID    string
	Page     int
	PageSize int
}

func (s Staging) Create(db *gorm.DB, item *model.StagingItem) error {
	now := time.Now().UTC()
	item.CreatedAt, item.UpdatedAt = now, now
	if item.Status == "" {
		item.Status = model.StagingPending
	}
	return db.Table(s.Table).Create(item).Error
}

func (s Staging) List(db *gorm.DB, q StagingQuery) ([]model.StagingItem, int64, error) {
	lq := ListQuery{Page: q.Page, PageSize: q.PageSize}.normalized()
	tx := db.Table(s.Table)
	if q.Status != "" {
		tx = tx.Where("status = ?", q.Status)
	}
	if q.Resource != "" {
		tx = tx.Where("resource = ?", q.Resource)
	}
	if q.JobID != "" {
		tx = tx.Where("job_id = ?", q.JobID)
	}
	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []model.StagingItem
	err := tx.Order("created_at DESC, id DESC").Limit(lq.PageSize).Offset((lq.Page - 1) * lq.PageSize).Find(&rows).Error
	return rows, total, err
}

// PendingIDs は、ジョブの承認待ちの候補の id を昇順に、afterID より大きいものから limit 件返す。
func (s Staging) PendingIDs(db *gorm.DB, jobID string, afterID uint64, limit int) ([]uint64, error) {
	var ids []uint64
	err := db.Table(s.Table).
		Where("job_id = ? AND status = ? AND id > ?", jobID, model.StagingPending, afterID).
		Order("id ASC").Limit(limit).Pluck("id", &ids).Error
	return ids, err
}

// Get は id で引く。見つからなければ gorm.ErrRecordNotFound。
func (s Staging) Get(db *gorm.DB, id uint64) (*model.StagingItem, error) {
	var item model.StagingItem
	if err := db.Table(s.Table).Where("id = ?", id).Take(&item).Error; err != nil {
		return nil, err
	}
	return &item, nil
}

// GetForUpdate は行ロックを取って引く。承認・却下の二重実行を防ぐため、書き込みトランザクションの中で使う。
func (s Staging) GetForUpdate(tx *gorm.DB, id uint64) (*model.StagingItem, error) {
	var item model.StagingItem
	err := tx.Table(s.Table).Clauses(forUpdate()).Where("id = ?", id).Take(&item).Error
	if err != nil {
		return nil, err
	}
	return &item, nil
}

// MarkReviewed は状態・レビュー者・反映先を更新する。
func (s Staging) MarkReviewed(tx *gorm.DB, id uint64, status string, sub, email string, appliedID *uint64, reason *string) error {
	now := time.Now().UTC()
	return tx.Table(s.Table).Where("id = ?", id).Updates(map[string]any{
		"status":            status,
		"reviewed_by_sub":   sub,
		"reviewed_by_email": email,
		"reviewed_at":       now,
		"applied_id":        appliedID,
		"reject_reason":     reason,
		"updated_at":        now,
	}).Error
}

// Media は素材（R2 のオブジェクト）のメタデータ。
type Media struct {
	Table string // 例: mh_admin.media_asset
}

func (m Media) Create(db *gorm.DB, a *model.MediaAsset) error {
	now := time.Now().UTC()
	a.CreatedAt, a.UpdatedAt = now, now
	return db.Table(m.Table).Create(a).Error
}

// Get は id で引く。見つからなければ gorm.ErrRecordNotFound。
func (m Media) Get(db *gorm.DB, id uint64) (*model.MediaAsset, error) {
	var a model.MediaAsset
	if err := db.Table(m.Table).Where("id = ?", id).Take(&a).Error; err != nil {
		return nil, err
	}
	return &a, nil
}

// SetCorrected は修正後の JSON と、それを検証した結果（validation_errors）を保存する。corrected が nil なら修正を取り消す。
func (s Staging) SetCorrected(tx *gorm.DB, id uint64, corrected, validationErrors *string) error {
	return tx.Table(s.Table).Where("id = ?", id).Updates(map[string]any{
		"corrected":         corrected,
		"validation_errors": validationErrors,
		"updated_at":        time.Now().UTC(),
	}).Error
}
