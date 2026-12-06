package staging_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

func pendingIn(t *testing.T, s *staging.Service, ctx context.Context, jobID string) int64 {
	t.Helper()
	p, err := s.List(ctx, repository.StagingQuery{JobID: jobID, Status: model.StagingPending, PageSize: 1})
	if err != nil {
		t.Fatal(err)
	}
	return p.Total
}

func TestImportCSV_RegistersPendingItems(t *testing.T) {
	s, _, env, ctx := setup(t)
	csv := "skill_id,name,description\nS1,攻撃,攻撃力が上がる\nS2,防御,\n"

	got, err := s.ImportCSV(ctx, "skill", strings.NewReader(csv))
	if err != nil {
		t.Fatal(err)
	}
	if got.Resource != "skill" || got.Total != 2 || got.Submitted != 2 || got.Skipped != 0 || !strings.HasPrefix(got.JobID, "csv-skill-") {
		t.Errorf("result = %+v", got)
	}
	if n := pendingIn(t, s, ctx, got.JobID); n != 2 {
		t.Errorf("pending = %d, want 2", n)
	}
	// 承認するまで本番には入らない
	if n := prodCount(env, "skill"); n != 0 {
		t.Errorf("production skill = %d, want 0", n)
	}
}

func TestImportCSV_SkipsUnchangedRows(t *testing.T) {
	s, data, _, ctx := setup(t)
	if _, err := data.Create(ctx, "skill", map[string]any{"skill_id": "S1", "name": "既存", "description": "x"}); err != nil {
		t.Fatal(err)
	}
	// ID を持たない関連テーブルは、全項目が同じ行を既存とみなす
	if _, err := data.Create(ctx, "armor", map[string]any{"armor_id": "A1", "name": "防具"}); err != nil {
		t.Fatal(err)
	}
	if _, err := data.Create(ctx, "armor_skill", map[string]any{"armor_id": "A1", "skill_id": "S1", "skill_name": "攻撃LV1"}); err != nil {
		t.Fatal(err)
	}

	skills, err := s.ImportCSV(ctx, "skill", strings.NewReader("skill_id,name\nS1,既存\nS2,防御\n"))
	if err != nil {
		t.Fatal(err)
	}
	if skills.Submitted != 1 || skills.Skipped != 1 {
		t.Errorf("skill result = %+v", skills)
	}
	rel, err := s.ImportCSV(ctx, "armor_skill", strings.NewReader("armor_id,skill_id,skill_name\nA1,S1,攻撃LV1\nA1,S2,防御LV1\n"))
	if err != nil {
		t.Fatal(err)
	}
	if rel.Submitted != 1 || rel.Skipped != 1 {
		t.Errorf("armor_skill result = %+v", rel)
	}
}

func TestImportCSV_UpdatesExistingRows(t *testing.T) {
	s, data, _, ctx := setup(t)
	created, err := data.Create(ctx, "skill", map[string]any{"skill_id": "S1", "name": "旧名", "description": "説明"})
	if err != nil {
		t.Fatal(err)
	}
	id := created.ID
	got, err := s.ImportCSV(ctx, "skill", strings.NewReader("skill_id,name,description\nS1,新名,説明\nS2,新規,x\n"))
	if err != nil {
		t.Fatal(err)
	}
	if got.Submitted != 2 || got.Updated != 1 || got.Skipped != 0 {
		t.Fatalf("result = %+v", got)
	}
	page, err := s.List(ctx, repository.StagingQuery{JobID: got.JobID})
	if err != nil {
		t.Fatal(err)
	}
	items := page.Items
	var upd *model.StagingItem
	for i := range items {
		if items[i].Operation == model.OpUpdate {
			upd = &items[i]
		}
	}
	if upd == nil || upd.TargetID == nil || *upd.TargetID != id {
		t.Fatalf("update item = %+v, want target %d", upd, id)
	}
	if strings.Contains(upd.Extracted, "description") {
		t.Errorf("extracted = %s, 変更のない項目は含めない", upd.Extracted)
	}
	// 承認すると、本番の既存の行が更新される
	if _, err := s.Approve(ctx, upd.ID); err != nil {
		t.Fatal(err)
	}
	rec, err := data.Get(ctx, "skill", id, false)
	if err != nil {
		t.Fatal(err)
	}
	if rec.Values["name"] != "新名" {
		t.Errorf("name = %v, want 新名", rec.Values["name"])
	}
}

func TestImportCSV_Errors(t *testing.T) {
	s, _, _, ctx := setup(t)
	tests := []struct {
		name     string
		resource string
		csv      string
		check    func(error) bool
	}{
		{"未知のデータ種別", "nope", "a\n1\n", func(err error) bool {
			var br *service.BadRequestError
			return errors.As(err, &br)
		}},
		{"形式の誤りは 422（1 件も登録しない）", "skill", "skill_id,name,nope\nS1,a,b\n", func(err error) bool {
			var ve *service.ValidationError
			return errors.As(err, &ve)
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := s.ImportCSV(ctx, tt.resource, strings.NewReader(tt.csv)); err == nil || !tt.check(err) {
				t.Fatalf("err = %v", err)
			}
		})
	}
}

func TestImportCSV_RequiresActor(t *testing.T) {
	s, _, _, _ := setup(t)
	_, err := s.ImportCSV(context.Background(), "skill", strings.NewReader("skill_id,name\nS1,a\n"))
	if !errors.Is(err, service.ErrNoActor) {
		t.Fatalf("err = %v, want ErrNoActor", err)
	}
}

func TestApproveJob_ApprovesInChunksAndReportsFailures(t *testing.T) {
	s, _, env, ctx := setup(t)
	// S3 の長さ超過は、形式の検証エラー（validation_errors）として保存され、承認時に失敗する
	csv := "skill_id,name\nS1,攻撃\nS2,防御\nS3," + strings.Repeat("あ", 300) + "\nS4,回避\n"
	imp, err := s.ImportCSV(ctx, "skill", strings.NewReader(csv))
	if err != nil {
		t.Fatal(err)
	}

	first, err := s.ApproveJob(ctx, imp.JobID, 0, 2)
	if err != nil {
		t.Fatal(err)
	}
	if first.Approved != 2 || len(first.Failed) != 0 || !first.HasMore || first.LastID == 0 {
		t.Fatalf("first = %+v", first)
	}
	second, err := s.ApproveJob(ctx, imp.JobID, first.LastID, 2)
	if err != nil {
		t.Fatal(err)
	}
	if second.Approved != 1 || len(second.Failed) != 1 || second.HasMore {
		t.Fatalf("second = %+v", second)
	}
	if f := second.Failed[0]; f.ID == 0 || f.Message == "" {
		t.Errorf("failure = %+v", f)
	}
	if n := prodCount(env, "skill"); n != 3 {
		t.Errorf("production skill = %d, want 3", n)
	}
	// 失敗した 1 件は pending のまま残る
	if n := pendingIn(t, s, ctx, imp.JobID); n != 1 {
		t.Errorf("pending = %d, want 1", n)
	}
}

func TestApproveJob_Validation(t *testing.T) {
	s, _, _, ctx := setup(t)
	if _, err := s.ApproveJob(ctx, "", 0, 10); err == nil {
		t.Error("job id is required")
	}
	if _, err := s.ApproveJob(context.Background(), "csv-x", 0, 10); !errors.Is(err, service.ErrNoActor) {
		t.Errorf("err = %v, want ErrNoActor", err)
	}
	got, err := s.ApproveJob(ctx, "no-such-job", 0, 10)
	if err != nil || got.Approved != 0 || got.HasMore {
		t.Errorf("empty job: %+v, %v", got, err)
	}
}

// CSV_DIR に cmd/mhdb-import の CSV があるときだけ、依存順（参照される側から）に取り込み → 一括承認して、失敗がないことを確かめる。
// 実データはカプコンの著作物でリポジトリに置かないため、CI では実行されない。
func TestImportCSV_RealCSV(t *testing.T) {
	dir := os.Getenv("CSV_DIR")
	if dir == "" {
		t.Skip("CSV_DIR is not set; skipping real CSV check")
	}
	s, _, env, ctx := setup(t)
	for _, name := range []string{"skill", "skill_level", "item", "armor", "armor_skill", "armor_required_item", "weapon"} {
		f, err := os.Open(filepath.Join(dir, name+".csv"))
		if err != nil {
			t.Fatal(err)
		}
		imp, err := s.ImportCSV(ctx, name, f)
		_ = f.Close()
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		start := time.Now()
		var approved, failed int
		var after uint64
		for {
			r, err := s.ApproveJob(ctx, imp.JobID, after, 500)
			if err != nil {
				t.Fatalf("%s: %v", name, err)
			}
			approved, failed, after = approved+r.Approved, failed+r.FailedN, r.LastID
			if !r.HasMore {
				break
			}
		}
		t.Logf("%s: %d rows, approved %d, failed %d, %s", name, imp.Total, approved, failed, time.Since(start).Round(time.Millisecond))
		if failed != 0 || approved != imp.Submitted {
			t.Errorf("%s: approved %d / failed %d, want %d / 0", name, approved, failed, imp.Submitted)
		}
		if n := prodCount(env, name); n != int64(imp.Submitted) {
			t.Errorf("%s: production rows = %d, want %d", name, n, imp.Submitted)
		}
	}
}
