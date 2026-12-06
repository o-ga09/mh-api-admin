package staging

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/csvimport"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

// ImportResult は CSV 取り込みの結果。
type ImportResult struct {
	JobID     string // 登録した候補をまとめるジョブ ID（csv-<データ種別>-<日時>）。ステージングの絞り込みと一括承認に使う
	Resource  string
	Total     int // CSV のデータ行数
	Submitted int // ステージングに pending で登録した件数
	Skipped   int // 本番に既にあるため登録しなかった件数
}

// ImportCSV は CSV の行を、ステージングへ pending で登録する。本番テーブルは変更しない（承認は管理画面で行う）。
// 形式の誤りがあれば、1 件も登録せず ValidationError を返す。本番に同じ行がある行は登録しない（上書きしない）。
// 項目の検証（必須・長さ・参照）は、手入力・抽出と同じく validation_errors に保存し、承認時に再検証する。
func (s *Service) ImportCSV(ctx context.Context, resource string, r io.Reader) (*ImportResult, error) {
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	res, ok := model.Lookup(resource)
	if !ok {
		return nil, &service.BadRequestError{Message: "unknown resource"}
	}
	rows, err := csvimport.Parse(res, r)
	if err != nil {
		return nil, err
	}

	out := &ImportResult{JobID: newJobID(resource), Resource: resource, Total: len(rows)}
	items := make([]*model.StagingItem, 0, len(rows))
	for _, row := range rows {
		found, err := s.existsInProduction(ctx, res, row)
		if err != nil {
			return nil, fmt.Errorf("check existing %s: %w", resource, err)
		}
		if found {
			out.Skipped++
			continue
		}
		body, err := encodeObject(row)
		if err != nil {
			return nil, fmt.Errorf("encode %s row: %w", resource, err)
		}
		items = append(items, &model.StagingItem{JobID: out.JobID, Resource: resource, Operation: model.OpCreate, Extracted: body})
	}
	if len(items) > 0 {
		if err := s.SubmitBatch(ctx, items, nil); err != nil {
			return nil, err
		}
	}
	out.Submitted = len(items)
	return out, nil
}

// existsInProduction は、行が本番に既にあるか。業務 ID があればその ID で、なければ全項目の一致で見る。
func (s *Service) existsInProduction(ctx context.Context, res *model.Resource, row map[string]any) (bool, error) {
	db := s.Conns.Read.WithContext(ctx)
	if res.BusinessID == "" {
		return repository.Records{}.ExistsRow(db, res, row)
	}
	id, ok := row[res.BusinessID]
	if !ok {
		return false, nil // 業務 ID が空の行は、検証エラーとして登録する
	}
	return repository.Records{}.Exists(db, res, res.BusinessID, id, 0)
}

func encodeObject(row map[string]any) (string, error) {
	b, err := json.Marshal(row)
	return string(b), err
}

func newJobID(resource string) string {
	return "csv-" + resource + "-" + time.Now().UTC().Format("20060102T150405")
}

const (
	defaultBatch = 200
	maxBatch     = 500
	maxFailures  = 50 // 応答に載せる失敗の最大数（残りは件数だけ）
)

// BatchFailure は一括承認で承認できなかった候補。pending のまま残る。
type BatchFailure struct {
	ID      uint64
	Message string
}

// BatchResult は一括承認 1 回分の結果。
type BatchResult struct {
	Approved int
	Failed   []BatchFailure // 先頭から maxFailures 件まで
	FailedN  int            // 失敗の総数
	LastID   uint64         // 処理した最後の候補の id。次の呼び出しの afterID に渡す
	HasMore  bool           // afterID より後に、まだ承認待ちの候補がある
}

// ApproveJob はジョブの承認待ちの候補を、id の昇順で afterID より後から最大 limit 件、1 件ずつ承認する。
// 件ごとにトランザクションで確定し、検証などで承認できない候補は失敗として記録して次へ進む（pending のまま残る）。
// 呼び出し側は、HasMore が偽になるまで LastID を afterID に渡して繰り返す（失敗した候補を繰り返し処理しないため）。
func (s *Service) ApproveJob(ctx context.Context, jobID string, afterID uint64, limit int) (*BatchResult, error) {
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	if jobID == "" {
		return nil, &service.ValidationError{Fields: []model.FieldError{{Field: "jobId", Message: "必須です"}}}
	}
	if limit <= 0 {
		limit = defaultBatch
	}
	limit = min(limit, maxBatch)

	ids, err := s.Repo.PendingIDs(s.Conns.Read.WithContext(ctx), jobID, afterID, limit+1)
	if err != nil {
		return nil, fmt.Errorf("list pending items: %w", err)
	}
	out := &BatchResult{HasMore: len(ids) > limit}
	if out.HasMore {
		ids = ids[:limit]
	}
	for _, id := range ids {
		out.LastID = id
		if _, err := s.Approve(ctx, id); err != nil {
			msg, ok := failureMessage(err)
			if !ok {
				return nil, err
			}
			out.FailedN++
			if len(out.Failed) < maxFailures {
				out.Failed = append(out.Failed, BatchFailure{ID: id, Message: msg})
			}
			continue
		}
		out.Approved++
	}
	return out, nil
}

// failureMessage は、候補ごとの失敗（続行できるもの）の説明。それ以外のエラー（DB 障害など）は ok=false で中断させる。
func failureMessage(err error) (string, bool) {
	var ve *service.ValidationError
	switch {
	case errors.As(err, &ve):
		parts := make([]string, 0, 3)
		for _, f := range ve.Fields {
			if len(parts) == 3 {
				break
			}
			parts = append(parts, f.Field+": "+f.Message)
		}
		return strings.Join(parts, " / "), true
	case errors.Is(err, service.ErrConflict):
		return "すでに処理されています", true
	case errors.Is(err, service.ErrNotFound):
		return "候補が見つかりません", true
	}
	return "", false
}
