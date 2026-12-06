package mhdb_test

import (
	"encoding/json"
	"errors"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/mhdb"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

func setup(t *testing.T) (*mhdb.Importer, *service.Data, *testdb.Env) {
	t.Helper()
	env := testdb.New(t)
	admin := env.Config.DB.AdminName
	data := &service.Data{Conns: env.Conns, Audit: audit.NewRecorder(admin)}
	stg := &staging.Service{Conns: env.Conns, Repo: repository.Staging{Table: admin + ".staging_item"}, Data: data}
	return &mhdb.Importer{Staging: stg, Conns: env.Conns}, data, env
}

func records() []mhdb.Record {
	return []mhdb.Record{
		{Resource: "skill", Values: map[string]any{"skill_id": "S1", "name": "攻撃", "description": "攻撃力が上がる。"}},
		{Resource: "skill", Values: map[string]any{"skill_id": "S2", "name": "防御", "description": "防御力が上がる。"}},
		{Resource: "armor", Values: map[string]any{"armor_id": "A1-head", "name": "テストヘルム"}},
		{Resource: "armor_skill", Values: map[string]any{"armor_id": "A1-head", "skill_id": "S1", "skill_name": "攻撃LV1"}},
	}
}

func pendingCount(t *testing.T, env *testdb.Env, jobID string) int64 {
	t.Helper()
	var n int64
	err := env.Conns.Read.Table(env.Config.DB.AdminName+".staging_item").
		Where("job_id = ? AND status = ?", jobID, model.StagingPending).Count(&n).Error
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func TestImporterRun_SubmitsPendingItems(t *testing.T) {
	im, _, env := setup(t)

	rep, err := im.Run(t.Context(), records(), "job-1")
	if err != nil {
		t.Fatal(err)
	}
	if rep.Submitted["skill"] != 2 || rep.Submitted["armor"] != 1 || rep.Submitted["armor_skill"] != 1 {
		t.Errorf("submitted = %v", rep.Submitted)
	}
	if n := pendingCount(t, env, "job-1"); n != 4 {
		t.Errorf("pending = %d, want 4", n)
	}
	// 承認するまで本番には入らない
	var prod int64
	env.Conns.Read.Table("skill").Count(&prod)
	if prod != 0 {
		t.Errorf("production skill = %d, want 0", prod)
	}
	// 抽出した JSON は API 名のオブジェクト
	var it model.StagingItem
	if err := env.Conns.Read.Table(env.Config.DB.AdminName+".staging_item").Where("job_id = ?", "job-1").Order("id").First(&it).Error; err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal([]byte(it.Extracted), &got); err != nil || got["skill_id"] != "S1" || it.Operation != model.OpCreate {
		t.Errorf("extracted = %s op = %s err = %v", it.Extracted, it.Operation, err)
	}
}

func TestImporterRun_SkipsExisting(t *testing.T) {
	im, data, env := setup(t)
	ctx := audit.WithActor(t.Context(), audit.Actor{Sub: "sub-owner", Email: "owner@example.com"})
	if _, err := data.Create(ctx, "skill", map[string]any{"skill_id": "S1", "name": "既存", "description": "既存"}); err != nil {
		t.Fatal(err)
	}
	if _, err := data.Create(ctx, "armor", map[string]any{"armor_id": "A1-head", "name": "既存ヘルム"}); err != nil {
		t.Fatal(err)
	}

	rep, err := im.Run(t.Context(), records(), "job-2")
	if err != nil {
		t.Fatal(err)
	}
	// 既存の skill S1 と armor A1-head は取り込まない。armor が既存なら、その armor_skill も取り込まない。
	if rep.Submitted["skill"] != 1 || rep.Submitted["armor"] != 0 || rep.Submitted["armor_skill"] != 0 {
		t.Errorf("submitted = %v", rep.Submitted)
	}
	if rep.Existing["skill"] != 1 || rep.Existing["armor"] != 1 || rep.Existing["armor_skill"] != 1 {
		t.Errorf("existing = %v", rep.Existing)
	}
	if n := pendingCount(t, env, "job-2"); n != 1 {
		t.Errorf("pending = %d, want 1", n)
	}
}

func TestImporterRun_RejectsSameJobID(t *testing.T) {
	im, _, env := setup(t)
	if _, err := im.Run(t.Context(), records(), "job-3"); err != nil {
		t.Fatal(err)
	}
	_, err := im.Run(t.Context(), records(), "job-3")
	if !errors.Is(err, mhdb.ErrAlreadyImported) {
		t.Fatalf("err = %v, want ErrAlreadyImported", err)
	}
	if n := pendingCount(t, env, "job-3"); n != 4 {
		t.Errorf("二重に登録しない: pending = %d", n)
	}
}

func TestImporterRun_RequiresJobID(t *testing.T) {
	im, _, _ := setup(t)
	if _, err := im.Run(t.Context(), records(), ""); err == nil {
		t.Fatal("error expected")
	}
}
