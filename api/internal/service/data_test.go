package service_test

import (
	"context"
	"errors"
	"testing"

	"github.com/o-ga09/mh-api-admin/api/internal/audit"
	"github.com/o-ga09/mh-api-admin/api/internal/model"
	"github.com/o-ga09/mh-api-admin/api/internal/repository"
	"github.com/o-ga09/mh-api-admin/api/internal/service"
	"github.com/o-ga09/mh-api-admin/api/internal/testdb"
)

var owner = audit.Actor{Sub: "sub-owner", Email: "owner@example.com"}

func setup(t *testing.T) (*service.Data, *testdb.Env, context.Context) {
	t.Helper()
	env := testdb.New(t)
	d := &service.Data{Conns: env.Conns, Audit: audit.NewRecorder(env.Config.DB.AdminName)}
	return d, env, audit.WithActor(context.Background(), owner)
}

func auditRows(t *testing.T, env *testdb.Env) []model.AuditLog {
	t.Helper()
	var rows []model.AuditLog
	if err := env.Conns.Read.Table(env.Config.DB.AdminName + ".audit_log").Order("id").Find(&rows).Error; err != nil {
		t.Fatal(err)
	}
	return rows
}

func wantValidation(t *testing.T, err error, field string) {
	t.Helper()
	var ve *service.ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("want ValidationError on %q, got %v", field, err)
	}
	for _, f := range ve.Fields {
		if f.Field == field {
			return
		}
	}
	t.Fatalf("want error on field %q, got %+v", field, ve.Fields)
}

func TestCreateUpdateDeleteWithAudit(t *testing.T) {
	d, env, ctx := setup(t)

	rec, err := d.Create(ctx, "monster", map[string]any{"monster_id": "m1", "name": "リオレウス"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Update(ctx, "monster", rec.ID, map[string]any{"name_en": "Rathalos"}); err != nil {
		t.Fatal(err)
	}
	got, _ := d.Get(ctx, "monster", rec.ID, false)
	if got.Values["name_en"] != "Rathalos" || got.Values["name"] != "リオレウス" {
		t.Fatalf("values: %+v", got.Values)
	}
	if err := d.Delete(ctx, "monster", rec.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := d.Get(ctx, "monster", rec.ID, false); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("deleted row must be not found: %v", err)
	}
	if got, err := d.Get(ctx, "monster", rec.ID, true); err != nil || got.DeletedAt == nil {
		t.Fatalf("includeDeleted: %+v %v", got, err)
	}

	rows := auditRows(t, env)
	if len(rows) != 3 {
		t.Fatalf("audit rows = %d, want 3", len(rows))
	}
	for i, op := range []string{model.OpCreate, model.OpUpdate, model.OpDelete} {
		r := rows[i]
		if r.Operation != op || r.Table != "monster" || r.ActorSub != owner.Sub || r.ActorEmail != owner.Email ||
			r.PrimaryKey == "" || r.At.IsZero() || r.StagingID != nil {
			t.Errorf("audit[%d] = %+v", i, r)
		}
	}
}

func TestValidationRules(t *testing.T) {
	d, env, ctx := setup(t)
	if _, err := d.Create(ctx, "monster", map[string]any{"name": "x"}); err == nil {
		t.Fatal("missing required must fail")
	} else {
		wantValidation(t, err, "monster_id")
	}

	m, _ := d.Create(ctx, "monster", map[string]any{"monster_id": "m1", "name": "A"})

	// 業務 ID の重複
	_, err := d.Create(ctx, "monster", map[string]any{"monster_id": "m1", "name": "B"})
	wantValidation(t, err, "monster_id")
	// 論理削除済みの ID は再利用できる
	m2, _ := d.Create(ctx, "monster", map[string]any{"monster_id": "m2", "name": "C"})
	_ = d.Delete(ctx, "monster", m2.ID)
	if _, err := d.Create(ctx, "monster", map[string]any{"monster_id": "m2", "name": "C2"}); err != nil {
		t.Fatalf("soft-deleted business id should be reusable: %v", err)
	}

	// 外部キー相当の存在確認
	_, err = d.Create(ctx, "field", map[string]any{"field_id": "f1", "name": "森", "monster_id": "nope"})
	wantValidation(t, err, "monster_id")
	if _, err = d.Create(ctx, "field", map[string]any{"field_id": "f1", "name": "森", "monster_id": "m1"}); err != nil {
		t.Fatal(err)
	}
	_, err = d.Create(ctx, "armor_skill", map[string]any{"armor_id": "a", "skill_id": "s", "skill_name": "x"})
	wantValidation(t, err, "armor_id")

	// 業務 ID は変更できない。同じ値なら無視される
	_, err = d.Update(ctx, "monster", m.ID, map[string]any{"monster_id": "m9"})
	wantValidation(t, err, "monster_id")
	if _, err := d.Update(ctx, "monster", m.ID, map[string]any{"monster_id": "m1", "name": "A2"}); err != nil {
		t.Fatal(err)
	}
	// 空の更新・存在しない行
	_, err = d.Update(ctx, "monster", m.ID, map[string]any{})
	wantValidation(t, err, "values")
	if _, err := d.Update(ctx, "monster", 99999, map[string]any{"name": "x"}); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("update missing: %v", err)
	}
	if err := d.Delete(ctx, "monster", 99999); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("delete missing: %v", err)
	}
	if _, err := d.Get(ctx, "nope", 1, false); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("unknown resource: %v", err)
	}

	// 失敗した書き込みは監査ログに残らない（成功した m1, m2, m2', f1, m1 更新, m2 削除 = 6 件）
	if n := len(auditRows(t, env)); n != 6 {
		t.Fatalf("audit rows = %d, want 6", n)
	}
}

func TestWriteAndAuditAreAtomic(t *testing.T) {
	d, env, ctx := setup(t)
	// 監査ログの書き込みが失敗する構成。本番テーブルの更新もロールバックされること。
	d.Audit = &audit.Recorder{Table: env.Config.DB.AdminName + ".no_such_table"}
	if _, err := d.Create(ctx, "monster", map[string]any{"monster_id": "m1", "name": "A"}); err == nil {
		t.Fatal("create must fail when audit fails")
	}
	var n int64
	env.Conns.Read.Table("monster").Count(&n)
	if n != 0 {
		t.Fatalf("monster row leaked despite audit failure: %d", n)
	}
	// 既存行の更新・削除も同様
	good := &service.Data{Conns: env.Conns, Audit: audit.NewRecorder(env.Config.DB.AdminName)}
	rec, _ := good.Create(ctx, "monster", map[string]any{"monster_id": "m2", "name": "B"})
	if _, err := d.Update(ctx, "monster", rec.ID, map[string]any{"name": "changed"}); err == nil {
		t.Fatal("update must fail when audit fails")
	}
	if err := d.Delete(ctx, "monster", rec.ID); err == nil {
		t.Fatal("delete must fail when audit fails")
	}
	got, err := good.Get(ctx, "monster", rec.ID, false)
	if err != nil || got.Values["name"] != "B" {
		t.Fatalf("row must be unchanged: %+v %v", got, err)
	}
}

func TestWriteRequiresActor(t *testing.T) {
	d, _, _ := setup(t)
	if _, err := d.Create(context.Background(), "monster", map[string]any{"monster_id": "m1", "name": "A"}); !errors.Is(err, service.ErrNoActor) {
		t.Fatalf("want ErrNoActor, got %v", err)
	}
}

func TestListBadInput(t *testing.T) {
	d, _, ctx := setup(t)
	var be *service.BadRequestError
	if _, err := d.List(ctx, "monster", repository.ListQuery{Filters: map[string]string{"zzz": "1"}}); !errors.As(err, &be) {
		t.Errorf("bad filter: %v", err)
	}
	if _, err := d.List(ctx, "monster", repository.ListQuery{Sort: "-zzz"}); !errors.As(err, &be) {
		t.Errorf("bad sort: %v", err)
	}
	p, err := d.List(ctx, "monster", repository.ListQuery{PageSize: 1000})
	if err != nil || p.PageSize != repository.MaxPageSize || p.Page != 1 {
		t.Errorf("page defaults: %+v %v", p, err)
	}
}

func TestHealth(t *testing.T) {
	d, _, ctx := setup(t)
	if h := d.Health(ctx); h.Status != "ok" {
		t.Fatalf("health: %+v", h)
	}
}
