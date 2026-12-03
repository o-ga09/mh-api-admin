// Package service は検証・監査・トランザクションをまとめた業務ロジック。HTTP には依存しない。
package service

import (
	"context"
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/api/internal/audit"
	"github.com/o-ga09/mh-api-admin/api/internal/db"
	"github.com/o-ga09/mh-api-admin/api/internal/model"
	"github.com/o-ga09/mh-api-admin/api/internal/repository"
)

// Page は一覧のページ。
type Page[T any] struct {
	Items    []T   `json:"items"`
	Total    int64 `json:"total"`
	Page     int   `json:"page"`
	PageSize int   `json:"pageSize"`
}

// Data は本番テーブルの一覧・取得・作成・更新・削除。
// 読み取りは Read 接続、書き込みは Write 接続のトランザクションで、本番テーブルの更新と監査ログを同時にコミットする。
type Data struct {
	Conns   *db.Conns
	Records repository.Records
	Audit   *audit.Recorder
}

func (d *Data) resource(name string) (*model.Resource, error) {
	res, ok := model.Lookup(name)
	if !ok {
		return nil, ErrNotFound
	}
	return res, nil
}

func (d *Data) List(ctx context.Context, resource string, q repository.ListQuery) (*Page[model.Record], error) {
	res, err := d.resource(resource)
	if err != nil {
		return nil, err
	}
	for name := range q.Filters {
		if _, ok := res.Field(name); !ok {
			return nil, &BadRequestError{fmt.Sprintf("unknown filter field %q", name)}
		}
	}
	if q.Sort != "" {
		name := q.Sort
		if name[0] == '-' {
			name = name[1:]
		}
		if _, ok := res.Field(name); !ok && name != "id" {
			return nil, &BadRequestError{fmt.Sprintf("unknown sort field %q", q.Sort)}
		}
	}
	rows, total, err := d.Records.List(d.Conns.Read.WithContext(ctx), res, q)
	if err != nil {
		return nil, err
	}
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 {
		q.PageSize = repository.DefaultPageSize
	}
	if q.PageSize > repository.MaxPageSize {
		q.PageSize = repository.MaxPageSize
	}
	return &Page[model.Record]{Items: rows, Total: total, Page: q.Page, PageSize: q.PageSize}, nil
}

func (d *Data) Get(ctx context.Context, resource string, id uint64, includeDeleted bool) (*model.Record, error) {
	res, err := d.resource(resource)
	if err != nil {
		return nil, err
	}
	rec, err := d.Records.Get(d.Conns.Read.WithContext(ctx), res, id, includeDeleted)
	return rec, mapNotFound(err)
}

// Create は 1 行作成する。
func (d *Data) Create(ctx context.Context, resource string, input map[string]any) (*model.Record, error) {
	res, err := d.resource(resource)
	if err != nil {
		return nil, err
	}
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return nil, ErrNoActor
	}
	var rec *model.Record
	err = d.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		id, err := d.CreateTx(tx, actor, res, input, nil)
		if err != nil {
			return err
		}
		rec, err = d.Records.Get(tx, res, id, true)
		return err
	})
	return rec, err
}

// CreateTx は呼び出し側のトランザクションの中で作成と監査ログの記録を行う。ステージングの承認も使う。
func (d *Data) CreateTx(tx *gorm.DB, actor audit.Actor, res *model.Resource, input map[string]any, stagingID *uint64) (uint64, error) {
	vals, errs := res.Validate(input, false)
	if len(errs) > 0 {
		return 0, &ValidationError{Fields: errs}
	}
	if errs, err := d.checkDB(tx, res, vals, 0); err != nil || len(errs) > 0 {
		if err != nil {
			return 0, err
		}
		return 0, &ValidationError{Fields: errs}
	}
	id, err := d.Records.Insert(tx, res, vals)
	if err != nil {
		return 0, err
	}
	return id, d.Audit.Record(tx, actor, res.Table, id, model.OpCreate, stagingID)
}

// Update は渡された項目だけを更新する。業務 ID は変更できない（他テーブルが参照しているため）。
func (d *Data) Update(ctx context.Context, resource string, id uint64, input map[string]any) (*model.Record, error) {
	res, err := d.resource(resource)
	if err != nil {
		return nil, err
	}
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return nil, ErrNoActor
	}
	var rec *model.Record
	err = d.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := d.UpdateTx(tx, actor, res, id, input, nil); err != nil {
			return err
		}
		var err error
		rec, err = d.Records.Get(tx, res, id, true)
		return err
	})
	return rec, err
}

// UpdateTx は呼び出し側のトランザクションの中で更新と監査ログの記録を行う。
func (d *Data) UpdateTx(tx *gorm.DB, actor audit.Actor, res *model.Resource, id uint64, input map[string]any, stagingID *uint64) error {
	vals, errs := res.Validate(input, true)
	if len(errs) > 0 {
		return &ValidationError{Fields: errs}
	}
	cur, err := d.Records.Get(tx, res, id, false)
	if err != nil {
		return mapNotFound(err)
	}
	if bid := res.BusinessID; bid != "" {
		if v, ok := vals[bid]; ok {
			if v != cur.Values[bid] {
				return invalid(bid, "業務 ID は変更できません")
			}
			delete(vals, bid) // 同じ値なら更新対象から外す
		}
	}
	if len(vals) == 0 {
		return invalid("values", "更新する項目がありません")
	}
	if errs, err := d.checkDB(tx, res, vals, id); err != nil || len(errs) > 0 {
		if err != nil {
			return err
		}
		return &ValidationError{Fields: errs}
	}
	n, err := d.Records.Update(tx, res, id, vals)
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return d.Audit.Record(tx, actor, res.Table, id, model.OpUpdate, stagingID)
}

// Delete は論理削除する（deleted_at を設定）。
func (d *Data) Delete(ctx context.Context, resource string, id uint64) error {
	res, err := d.resource(resource)
	if err != nil {
		return err
	}
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return ErrNoActor
	}
	return d.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		n, err := d.Records.SoftDelete(tx, res, id)
		if err != nil {
			return err
		}
		if n == 0 {
			return ErrNotFound
		}
		return d.Audit.Record(tx, actor, res.Table, id, model.OpDelete, nil)
	})
}

// checkDB は DB を引く検証。業務 ID の一意性と、外部キー相当の参照先の存在。
func (d *Data) checkDB(tx *gorm.DB, res *model.Resource, vals map[string]any, selfID uint64) ([]model.FieldError, error) {
	var errs []model.FieldError
	if bid := res.BusinessID; bid != "" {
		if v, ok := vals[bid]; ok && v != nil {
			exists, err := d.Records.Exists(tx, res, bid, v, selfID)
			if err != nil {
				return nil, err
			}
			if exists {
				errs = append(errs, model.FieldError{Field: bid, Message: "既に使われている ID です"})
			}
		}
	}
	for _, f := range res.Fields {
		v, ok := vals[f.Name]
		if !ok || v == nil || f.Ref == nil {
			continue
		}
		target, _ := model.Lookup(f.Ref.Resource)
		exists, err := d.Records.Exists(tx, target, f.Ref.Field, v, 0)
		if err != nil {
			return nil, err
		}
		if !exists {
			errs = append(errs, model.FieldError{Field: f.Name, Message: fmt.Sprintf("%s に存在しない ID です", target.Label)})
		}
	}
	return errs, nil
}

// HealthResult は自身の DB 接続可否。
type HealthResult struct {
	Status     string    `json:"status"` // ok / error
	ResponseMs int64     `json:"responseMs"`
	CheckedAt  time.Time `json:"checkedAt"`
	Error      string    `json:"error,omitempty"`
}

// Health は Read 接続で SELECT 1 を実行する。
func (d *Data) Health(ctx context.Context) HealthResult {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	start := time.Now()
	err := d.Conns.Ping(ctx)
	r := HealthResult{Status: "ok", ResponseMs: time.Since(start).Milliseconds(), CheckedAt: start.UTC()}
	if err != nil {
		r.Status = "error"
		r.Error = "database unreachable"
	}
	return r
}

// AuditList は監査ログの一覧。
type AuditList struct {
	Conns *db.Conns
	Repo  repository.Audit
}

func (a *AuditList) List(ctx context.Context, q repository.AuditQuery) (*Page[model.AuditLog], error) {
	switch q.Operation {
	case "", model.OpCreate, model.OpUpdate, model.OpDelete:
	default:
		return nil, &BadRequestError{"invalid operation"}
	}
	if q.Table != "" {
		if _, ok := model.Lookup(q.Table); !ok {
			return nil, &BadRequestError{"unknown table"}
		}
	}
	rows, total, err := a.Repo.List(a.Conns.Read.WithContext(ctx), q)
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
	return &Page[model.AuditLog]{Items: rows, Total: total, Page: p, PageSize: ps}, nil
}

func mapNotFound(err error) error {
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return ErrNotFound
	}
	return err
}
