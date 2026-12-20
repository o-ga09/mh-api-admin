package repository

import (
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

// Jobs は抽出ジョブ（extraction_job）の保存。状態の遷移は条件付きの UPDATE で行い、
// 複数のワーカー（再起動前後のプロセスなど）が同じジョブを二重に実行しないようにする。
type Jobs struct {
	Table string // 例: mh_admin.extraction_job
}

type JobQuery struct {
	Status   string // 保存される状態（uploaded / extracting / extracted / failed）
	Resource string
	MediaID  uint64
	Page     int
	PageSize int
}

func (j Jobs) Create(db *gorm.DB, job *model.ExtractionJob) error {
	if job.CreatedAt.IsZero() { // 呼び出し側が時刻を決めていれば（上限の判定と同じ時計を使うため）それに従う
		job.CreatedAt = time.Now().UTC()
	}
	job.UpdatedAt = job.CreatedAt
	if job.Status == "" {
		job.Status = model.JobUploaded
	}
	return db.Table(j.Table).Create(job).Error
}

// Get は id で引く。見つからなければ gorm.ErrRecordNotFound。
func (j Jobs) Get(db *gorm.DB, id uint64) (*model.ExtractionJob, error) {
	var job model.ExtractionJob
	if err := db.Table(j.Table).Where("id = ?", id).Take(&job).Error; err != nil {
		return nil, err
	}
	return &job, nil
}

// GetForUpdate は行ロックを取って引く（再試行の二重実行を防ぐ）。
func (j Jobs) GetForUpdate(tx *gorm.DB, id uint64) (*model.ExtractionJob, error) {
	var job model.ExtractionJob
	if err := tx.Table(j.Table).Clauses(forUpdate()).Where("id = ?", id).Take(&job).Error; err != nil {
		return nil, err
	}
	return &job, nil
}

// List は新しい順に返す。
func (j Jobs) List(db *gorm.DB, q JobQuery) ([]model.ExtractionJob, int64, error) {
	lq := ListQuery{Page: q.Page, PageSize: q.PageSize}.normalized()
	tx := db.Table(j.Table)
	if q.Status != "" {
		tx = tx.Where("status = ?", q.Status)
	}
	if q.Resource != "" {
		tx = tx.Where("resource = ?", q.Resource)
	}
	if q.MediaID != 0 {
		tx = tx.Where("media_id = ?", q.MediaID)
	}
	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []model.ExtractionJob
	err := tx.Order("created_at DESC, id DESC").Limit(lq.PageSize).Offset((lq.Page - 1) * lq.PageSize).Find(&rows).Error
	return rows, total, err
}

// CountSince は since 以降に作成、または（再）実行を開始したジョブの数。1 日あたりの上限の判定に使う。
func (j Jobs) CountSince(db *gorm.DB, since time.Time) (int64, error) {
	var n int64
	err := db.Table(j.Table).Where("created_at >= ? OR started_at >= ?", since, since).Count(&n).Error
	return n, err
}

// QueuedIDs は待機中のジョブの id を古い順に最大 limit 件返す。
func (j Jobs) QueuedIDs(db *gorm.DB, limit int) ([]uint64, error) {
	var ids []uint64
	err := db.Table(j.Table).Where("status = ?", model.JobUploaded).Order("id ASC").Limit(limit).Pluck("id", &ids).Error
	return ids, err
}

// Claim は待機中のジョブを抽出中にして取得する。他のワーカーに先に取られていたら false。
// attempts はこの時点で 1 増やす（Vertex AI を呼ぶ前に数えるので、落ちても無限には再実行されない）。
func (j Jobs) Claim(db *gorm.DB, id uint64, now time.Time) (bool, error) {
	res := db.Table(j.Table).Where("id = ? AND status = ?", id, model.JobUploaded).Updates(map[string]any{
		"status":         model.JobExtracting,
		"attempts":       gorm.Expr("attempts + 1"),
		"started_at":     now,
		"heartbeat_at":   now,
		"failure_reason": nil,
		"finished_at":    nil,
		"progress_sec":   nil,
		"partial_result": nil,
		"progress_at":    now,
		"updated_at":     now,
	})
	return res.RowsAffected == 1, res.Error
}

// Progress は抽出中のジョブの途中状態（動画内の位置と、確定済みの候補の JSON）を保存する。
// 抽出中でなければ（回収された・完了したなど）何もしない。partial が空なら項目はまだ無い。
func (j Jobs) Progress(db *gorm.DB, id uint64, sec *float64, partial string, now time.Time) error {
	var p any
	if partial != "" {
		p = partial
	}
	return db.Table(j.Table).Where("id = ? AND status = ?", id, model.JobExtracting).
		Updates(map[string]any{"progress_sec": sec, "partial_result": p, "progress_at": now}).Error
}

// Heartbeat は抽出中のジョブの生存を記録する。
func (j Jobs) Heartbeat(db *gorm.DB, id uint64, now time.Time) error {
	return db.Table(j.Table).Where("id = ? AND status = ?", id, model.JobExtracting).
		Updates(map[string]any{"heartbeat_at": now, "updated_at": now}).Error
}

// Requeue は抽出中のジョブを待機に戻す（シャットダウン時の中断）。
func (j Jobs) Requeue(db *gorm.DB, id uint64, now time.Time) error {
	return db.Table(j.Table).Where("id = ? AND status = ?", id, model.JobExtracting).
		Updates(map[string]any{"status": model.JobUploaded, "heartbeat_at": nil, "updated_at": now}).Error
}

// Fail は抽出中のジョブを失敗にする。
func (j Jobs) Fail(db *gorm.DB, id uint64, reason string, in, out *int64, now time.Time) error {
	return db.Table(j.Table).Where("id = ? AND status = ?", id, model.JobExtracting).Updates(map[string]any{
		"status": model.JobFailed, "failure_reason": reason, "input_tokens": in, "output_tokens": out,
		"heartbeat_at": nil, "finished_at": now, "updated_at": now,
	}).Error
}

// Complete は抽出中のジョブを抽出済みにする（候補の登録と同じトランザクションで呼ぶ）。
// 抽出中でなければ（回収されて他で動いているなど）false。
func (j Jobs) Complete(tx *gorm.DB, id uint64, candidates int, in, out *int64, now time.Time) (bool, error) {
	res := tx.Table(j.Table).Where("id = ? AND status = ?", id, model.JobExtracting).Updates(map[string]any{
		"status": model.JobExtracted, "candidates": candidates, "input_tokens": in, "output_tokens": out,
		"failure_reason": nil, "heartbeat_at": nil, "finished_at": now, "updated_at": now,
		"partial_result": nil, "progress_at": now,
	})
	return res.RowsAffected == 1, res.Error
}

// RecoverStale は heartbeat が before より古い抽出中のジョブを待機に戻し、その件数を返す。
// プロセスの再起動・強制終了で抽出中のまま残ったジョブを救う。
func (j Jobs) RecoverStale(db *gorm.DB, before, now time.Time) (int64, error) {
	res := db.Table(j.Table).Where("status = ? AND (heartbeat_at IS NULL OR heartbeat_at < ?)", model.JobExtracting, before).
		Updates(map[string]any{"status": model.JobUploaded, "heartbeat_at": nil, "updated_at": now})
	return res.RowsAffected, res.Error
}

// Retry は失敗したジョブを待機に戻す。失敗でなければ false。
func (j Jobs) Retry(tx *gorm.DB, id uint64, now time.Time) (bool, error) {
	res := tx.Table(j.Table).Where("id = ? AND status = ?", id, model.JobFailed).Updates(map[string]any{
		"status": model.JobUploaded, "failure_reason": nil, "finished_at": nil, "heartbeat_at": nil, "updated_at": now,
	})
	return res.RowsAffected == 1, res.Error
}

// Cancel は待機中または抽出中のジョブを中止（失敗扱い・途中状態破棄）にする。
// 既に完了・失敗していれば false。progress_at も進めて SSE が即座に終了イベントを送れるようにする。
func (j Jobs) Cancel(tx *gorm.DB, id uint64, reason string, now time.Time) (bool, error) {
	res := tx.Table(j.Table).Where("id = ? AND status IN ?", id, []string{model.JobUploaded, model.JobExtracting}).Updates(map[string]any{
		"status": model.JobFailed, "failure_reason": reason, "partial_result": nil,
		"heartbeat_at": nil, "finished_at": now, "progress_at": now, "updated_at": now,
	})
	return res.RowsAffected == 1, res.Error
}

// StagingCounts は job_id（ジョブ id の 10 進文字列）ごと・状態ごとのステージングの件数。
type StagingCounts map[string]map[string]int

// CountsByJob は jobIDs のステージングの件数を状態別に数える。
func (s Staging) CountsByJob(db *gorm.DB, jobIDs []string) (StagingCounts, error) {
	out := StagingCounts{}
	if len(jobIDs) == 0 {
		return out, nil
	}
	var rows []struct {
		JobID  string
		Status string
		N      int
	}
	err := db.Table(s.Table).Select("job_id, status, COUNT(*) AS n").Where("job_id IN ?", jobIDs).Group("job_id, status").Scan(&rows).Error
	for _, r := range rows {
		if out[r.JobID] == nil {
			out[r.JobID] = map[string]int{}
		}
		out[r.JobID][r.Status] = r.N
	}
	return out, err
}

// List は素材を新しい順に返す。kind が空なら全種別。
func (m Media) List(db *gorm.DB, q MediaQuery) ([]model.MediaAsset, int64, error) {
	lq := ListQuery{Page: q.Page, PageSize: q.PageSize}.normalized()
	tx := db.Table(m.Table)
	if q.Kind != "" {
		tx = tx.Where("kind = ?", q.Kind)
	}
	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []model.MediaAsset
	err := tx.Order("created_at DESC, id DESC").Limit(lq.PageSize).Offset((lq.Page - 1) * lq.PageSize).Find(&rows).Error
	return rows, total, err
}

type MediaQuery struct {
	Kind     string
	Page     int
	PageSize int
}

// GetMany は ids の素材を id → 素材で返す。
func (m Media) GetMany(db *gorm.DB, ids []uint64) (map[uint64]model.MediaAsset, error) {
	out := map[uint64]model.MediaAsset{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []model.MediaAsset
	if err := db.Table(m.Table).Where("id IN ?", ids).Find(&rows).Error; err != nil {
		return nil, err
	}
	for _, r := range rows {
		out[r.ID] = r
	}
	return out, nil
}
