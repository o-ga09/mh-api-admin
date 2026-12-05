// Package staging は抽出結果の候補（ステージング）の承認・却下を扱う。
// 候補は管理画面専用スキーマに置き、承認すると本番テーブルへ反映する（ADR-0004）。
package staging

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

type Service struct {
	Conns *db.Conns
	Repo  repository.Staging
	Media repository.Media // 素材のメタデータ（Create で mediaId の存在を確かめる）
	Data  *service.Data
}

// CreateInput は HTTP から候補を登録する入力。Extracted は抽出した JSON オブジェクトの生の本文
// （数値の精度を保つため、いったん map に通さない）。
type CreateInput struct {
	JobID     string
	Resource  string
	Operation string
	TargetID  *uint64
	MediaID   *uint64
	Extracted json.RawMessage
}

// Create は抽出結果を pending で登録する。jobId は必須で、mediaId があれば素材が存在することを確かめる。
// 項目の形式の検証エラーは拒否せず validation_errors に保存する（承認時に再検証する。Submit と同じ）。
// 本番テーブルは変更しないので、監査ログは記録しない。
func (s *Service) Create(ctx context.Context, in CreateInput) (*model.StagingItem, error) {
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	if in.JobID == "" {
		return nil, &service.ValidationError{Fields: []model.FieldError{{Field: "jobId", Message: "必須です"}}}
	}
	if in.MediaID != nil {
		_, err := s.Media.Get(s.Conns.Write.WithContext(ctx), *in.MediaID)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, &service.ValidationError{Fields: []model.FieldError{{Field: "mediaId", Message: "存在しない素材です"}}}
		}
		if err != nil {
			return nil, err
		}
	}
	item := &model.StagingItem{
		JobID: in.JobID, MediaID: in.MediaID, Resource: in.Resource, Operation: in.Operation,
		TargetID: in.TargetID, Extracted: string(in.Extracted),
	}
	if err := s.Submit(ctx, item); err != nil {
		return nil, err
	}
	return s.Repo.Get(s.Conns.Write.WithContext(ctx), item.ID)
}

// Submit は候補を pending で保存する。抽出パイプラインから使う入口（HTTP には出していない）。
// 形式の検証エラーは validation_errors に保存し、承認時に再検証する。
func (s *Service) Submit(ctx context.Context, item *model.StagingItem) error {
	if err := prepare(item); err != nil {
		return err
	}
	return s.Repo.Create(s.Conns.Write.WithContext(ctx), item)
}

// SubmitBatch は複数の候補を 1 つのトランザクションで pending 登録する。同じトランザクションで after を呼ぶ
// （抽出ジョブを抽出済みにする更新など）。どれか 1 件でも失敗したら全件ロールバックする。
func (s *Service) SubmitBatch(ctx context.Context, items []*model.StagingItem, after func(tx *gorm.DB) error) error {
	for _, it := range items {
		if err := prepare(it); err != nil {
			return err
		}
	}
	return s.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, it := range items {
			if err := s.Repo.Create(tx, it); err != nil {
				return err
			}
		}
		if after == nil {
			return nil
		}
		return after(tx)
	})
}

// prepare は候補の種別・操作・本文を確かめ、形式の検証エラーを validation_errors に入れる（拒否はしない）。
func prepare(item *model.StagingItem) error {
	res, ok := model.Lookup(item.Resource)
	if !ok {
		return &service.BadRequestError{Message: "unknown resource"}
	}
	switch item.Operation {
	case "":
		item.Operation = model.OpCreate
	case model.OpCreate:
	case model.OpUpdate:
		if item.TargetID == nil {
			return &service.BadRequestError{Message: "target_id is required for update"}
		}
	default:
		return &service.BadRequestError{Message: "operation must be create or update"}
	}
	payload, err := decodeObject(item.Payload())
	if err != nil {
		return &service.BadRequestError{Message: "payload must be a JSON object"}
	}
	item.ValidationErrors = validationJSON(res, payload, item.Operation == model.OpUpdate)
	return nil
}

// validationJSON は検証エラーを JSON にする。エラーがなければ nil。
func validationJSON(res *model.Resource, payload map[string]any, partial bool) *string {
	_, errs := res.Validate(payload, partial)
	if len(errs) == 0 {
		return nil
	}
	b, _ := json.Marshal(errs)
	str := string(b)
	return &str
}

// SaveCorrected は pending の候補の修正後データを保存し、修正後の値を検証し直す（エラーは validation_errors に入れる）。
// corrected が nil なら修正を取り消し、抽出した値に戻す。承認済み・却下済みは ErrConflict。
// 本番テーブルは変更しないので、監査ログは記録しない（Create と同じ）。
func (s *Service) SaveCorrected(ctx context.Context, id uint64, corrected json.RawMessage) (*model.StagingItem, error) {
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	var obj map[string]any
	if len(corrected) > 0 && string(corrected) != "null" {
		var err error
		if obj, err = decodeObject(string(corrected)); err != nil {
			return nil, &service.ValidationError{Fields: []model.FieldError{{Field: "corrected", Message: "JSON オブジェクトで指定してください"}}}
		}
	}
	var out *model.StagingItem
	err := s.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		item, err := s.lockPending(tx, id)
		if err != nil {
			return err
		}
		res, ok := model.Lookup(item.Resource)
		if !ok {
			return &service.ValidationError{Fields: []model.FieldError{{Field: "resource", Message: "未知のデータ種別です"}}}
		}
		var str *string
		if obj != nil {
			c := string(corrected)
			str = &c
		} else {
			// 修正を取り消すと、検証の対象は抽出した値に戻る
			if obj, err = decodeObject(item.Extracted); err != nil {
				return &service.ValidationError{Fields: []model.FieldError{{Field: "extracted", Message: "JSON オブジェクトではありません"}}}
			}
		}
		if err := s.Repo.SetCorrected(tx, id, str, validationJSON(res, obj, item.Operation == model.OpUpdate)); err != nil {
			return err
		}
		out, err = s.Repo.Get(tx, id)
		return err
	})
	return out, err
}

func (s *Service) List(ctx context.Context, q repository.StagingQuery) (*service.Page[model.StagingItem], error) {
	switch q.Status {
	case "", model.StagingPending, model.StagingRegistered, model.StagingRejected:
	default:
		return nil, &service.BadRequestError{Message: "invalid status"}
	}
	if q.Resource != "" {
		if _, ok := model.Lookup(q.Resource); !ok {
			return nil, &service.BadRequestError{Message: "unknown resource"}
		}
	}
	rows, total, err := s.Repo.List(s.Conns.Read.WithContext(ctx), q)
	if err != nil {
		return nil, err
	}
	p, ps := q.Page, q.PageSize
	if p < 1 {
		p = 1
	}
	if ps < 1 {
		ps = repository.DefaultPageSize
	}
	if ps > repository.MaxPageSize {
		ps = repository.MaxPageSize
	}
	return &service.Page[model.StagingItem]{Items: rows, Total: total, Page: p, PageSize: ps}, nil
}

func (s *Service) Get(ctx context.Context, id uint64) (*model.StagingItem, error) {
	item, err := s.Repo.Get(s.Conns.Read.WithContext(ctx), id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, service.ErrNotFound
	}
	return item, err
}

// Approve は候補を本番テーブルへ反映する。本番テーブルの更新・監査ログ・ステージングの状態更新を
// 1 つのトランザクションで確定する。検証に失敗したら何も変更せず ValidationError を返す。
func (s *Service) Approve(ctx context.Context, id uint64) (*model.StagingItem, error) {
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return nil, service.ErrNoActor
	}
	var out *model.StagingItem
	err := s.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		item, err := s.lockPending(tx, id)
		if err != nil {
			return err
		}
		res, ok := model.Lookup(item.Resource)
		if !ok {
			return &service.ValidationError{Fields: []model.FieldError{{Field: "resource", Message: "未知のデータ種別です"}}}
		}
		payload, err := decodeObject(item.Payload())
		if err != nil {
			return &service.ValidationError{Fields: []model.FieldError{{Field: "payload", Message: "JSON オブジェクトではありません"}}}
		}
		var applied uint64
		switch item.Operation {
		case model.OpUpdate:
			if item.TargetID == nil {
				return &service.ValidationError{Fields: []model.FieldError{{Field: "target_id", Message: "更新対象がありません"}}}
			}
			applied = *item.TargetID
			err = s.Data.UpdateTx(tx, actor, res, applied, payload, &item.ID)
		default:
			applied, err = s.Data.CreateTx(tx, actor, res, payload, &item.ID)
		}
		if err != nil {
			return err
		}
		if err := s.Repo.MarkReviewed(tx, id, model.StagingRegistered, actor.Sub, actor.Email, &applied, nil); err != nil {
			return err
		}
		out, err = s.Repo.Get(tx, id)
		return err
	})
	return out, err
}

// Reject は候補を却下する。本番テーブルは変更しない（監査ログは書き込みのみ対象のため記録しない）。
func (s *Service) Reject(ctx context.Context, id uint64, reason string) (*model.StagingItem, error) {
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return nil, service.ErrNoActor
	}
	if len([]rune(reason)) > 500 {
		return nil, &service.ValidationError{Fields: []model.FieldError{{Field: "reason", Message: "500 文字以内で入力してください"}}}
	}
	var out *model.StagingItem
	err := s.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if _, err := s.lockPending(tx, id); err != nil {
			return err
		}
		var r *string
		if reason != "" {
			r = &reason
		}
		if err := s.Repo.MarkReviewed(tx, id, model.StagingRejected, actor.Sub, actor.Email, nil, r); err != nil {
			return err
		}
		var err error
		out, err = s.Repo.Get(tx, id)
		return err
	})
	return out, err
}

func (s *Service) lockPending(tx *gorm.DB, id uint64) (*model.StagingItem, error) {
	item, err := s.Repo.GetForUpdate(tx, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, service.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if item.Status != model.StagingPending {
		return nil, fmt.Errorf("%w: status is %s", service.ErrConflict, item.Status)
	}
	return item, nil
}

func decodeObject(s string) (map[string]any, error) {
	dec := json.NewDecoder(bytes.NewReader([]byte(s)))
	dec.UseNumber()
	var m map[string]any
	if err := dec.Decode(&m); err != nil {
		return nil, err
	}
	if m == nil {
		return nil, errors.New("null object")
	}
	return m, nil
}
