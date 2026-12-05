package staging_test

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

func setup(t *testing.T) (*staging.Service, *service.Data, *testdb.Env, context.Context) {
	t.Helper()
	env := testdb.New(t)
	admin := env.Config.DB.AdminName
	data := &service.Data{Conns: env.Conns, Audit: audit.NewRecorder(admin)}
	s := &staging.Service{Conns: env.Conns, Repo: repository.Staging{Table: admin + ".staging_item"}, Data: data}
	ctx := audit.WithActor(context.Background(), audit.Actor{Sub: "sub-owner", Email: "owner@example.com"})
	return s, data, env, ctx
}

func submit(t *testing.T, s *staging.Service, ctx context.Context, res, payload string) *model.StagingItem {
	t.Helper()
	it := &model.StagingItem{JobID: "job-1", Resource: res, Extracted: payload}
	if err := s.Submit(ctx, it); err != nil {
		t.Fatal(err)
	}
	return it
}

func prodCount(env *testdb.Env, table string) int64 {
	var n int64
	env.Conns.Read.Table(table).Count(&n)
	return n
}

func TestApproveCreatesRowAuditsAndMarksRegistered(t *testing.T) {
	s, data, env, ctx := setup(t)
	it := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":"抽出されたモンスター"}`)
	if it.Status != model.StagingPending || it.ID == 0 {
		t.Fatalf("submit: %+v", it)
	}
	// 承認前は本番に入らない
	if n := prodCount(env, "monster"); n != 0 {
		t.Fatalf("staging must not touch production before approval: %d", n)
	}

	got, err := s.Approve(ctx, it.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != model.StagingRegistered || got.AppliedID == nil || got.ReviewedByEmail == nil || *got.ReviewedByEmail != "owner@example.com" || got.ReviewedAt == nil {
		t.Fatalf("approved item: %+v", got)
	}
	rec, err := data.Get(ctx, "monster", *got.AppliedID, false)
	if err != nil || rec.Values["name"] != "抽出されたモンスター" {
		t.Fatalf("applied record: %+v %v", rec, err)
	}
	var a model.AuditLog
	if err := env.Conns.Read.Table(env.Config.DB.AdminName + ".audit_log").Take(&a).Error; err != nil {
		t.Fatal(err)
	}
	if a.Operation != model.OpCreate || a.StagingID == nil || *a.StagingID != it.ID {
		t.Fatalf("audit: %+v", a)
	}
	// 二重承認・承認後の却下は 409
	if _, err := s.Approve(ctx, it.ID); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("re-approve: %v", err)
	}
	if _, err := s.Reject(ctx, it.ID, "x"); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("reject after approve: %v", err)
	}
	if n := prodCount(env, "monster"); n != 1 {
		t.Fatalf("monster rows = %d", n)
	}
}

func TestApproveUsesCorrectedPayload(t *testing.T) {
	s, data, _, ctx := setup(t)
	it := &model.StagingItem{Resource: "monster", Extracted: `{"monster_id":"m1","name":"誤認識"}`}
	fixed := `{"monster_id":"m1","name":"リオレウス"}`
	it.Corrected = &fixed
	if err := s.Submit(ctx, it); err != nil {
		t.Fatal(err)
	}
	got, err := s.Approve(ctx, it.ID)
	if err != nil {
		t.Fatal(err)
	}
	rec, _ := data.Get(ctx, "monster", *got.AppliedID, false)
	if rec.Values["name"] != "リオレウス" {
		t.Fatalf("corrected payload must win: %+v", rec.Values)
	}
}

func TestApproveInvalidPayloadChangesNothing(t *testing.T) {
	s, _, env, ctx := setup(t)
	// 参照先のモンスターがない
	it := submit(t, s, ctx, "field", `{"field_id":"f1","name":"森","monster_id":"missing"}`)
	_, err := s.Approve(ctx, it.ID)
	var ve *service.ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("want validation error, got %v", err)
	}
	got, _ := s.Get(ctx, it.ID)
	if got.Status != model.StagingPending || got.AppliedID != nil {
		t.Fatalf("failed approval must keep pending: %+v", got)
	}
	if prodCount(env, "field") != 0 {
		t.Fatal("no production row expected")
	}
	var n int64
	env.Conns.Read.Table(env.Config.DB.AdminName + ".audit_log").Count(&n)
	if n != 0 {
		t.Fatalf("no audit expected, got %d", n)
	}
}

func TestSubmitRecordsValidationErrors(t *testing.T) {
	s, _, _, ctx := setup(t)
	it := submit(t, s, ctx, "monster", `{"name":"ID がない"}`)
	if it.ValidationErrors == nil {
		t.Fatal("static validation errors should be stored on the candidate")
	}
	if err := s.Submit(ctx, &model.StagingItem{Resource: "nope", Extracted: `{}`}); err == nil {
		t.Error("unknown resource")
	}
	if err := s.Submit(ctx, &model.StagingItem{Resource: "monster", Extracted: `[1]`}); err == nil {
		t.Error("payload must be an object")
	}
	if err := s.Submit(ctx, &model.StagingItem{Resource: "monster", Operation: model.OpUpdate, Extracted: `{}`}); err == nil {
		t.Error("update needs target_id")
	}
}

func TestApproveUpdate(t *testing.T) {
	s, data, _, ctx := setup(t)
	rec, _ := data.Create(ctx, "monster", map[string]any{"monster_id": "m1", "name": "旧"})
	it := &model.StagingItem{Resource: "monster", Operation: model.OpUpdate, TargetID: &rec.ID, Extracted: `{"name":"新"}`}
	if err := s.Submit(ctx, it); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve(ctx, it.ID); err != nil {
		t.Fatal(err)
	}
	got, _ := data.Get(ctx, "monster", rec.ID, false)
	if got.Values["name"] != "新" {
		t.Fatalf("%+v", got.Values)
	}
}

func TestReject(t *testing.T) {
	s, _, env, ctx := setup(t)
	it := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":"x"}`)
	got, err := s.Reject(ctx, it.ID, "誤認識")
	if err != nil {
		t.Fatal(err)
	}
	if got.Status != model.StagingRejected || got.RejectReason == nil || *got.RejectReason != "誤認識" {
		t.Fatalf("%+v", got)
	}
	if prodCount(env, "monster") != 0 {
		t.Fatal("reject must not write production")
	}
	if _, err := s.Approve(ctx, it.ID); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("approve after reject: %v", err)
	}
	if _, err := s.Get(ctx, 424242); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("get missing: %v", err)
	}
}

func TestListFilters(t *testing.T) {
	s, _, _, ctx := setup(t)
	a := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":"a"}`)
	submit(t, s, ctx, "item", `{"item_id":"i1","name":"b"}`)
	if _, err := s.Approve(ctx, a.ID); err != nil {
		t.Fatal(err)
	}
	p, err := s.List(ctx, repository.StagingQuery{Status: model.StagingPending})
	if err != nil || p.Total != 1 || p.Items[0].Resource != "item" {
		t.Fatalf("pending: %+v %v", p, err)
	}
	p, _ = s.List(ctx, repository.StagingQuery{Resource: "monster"})
	if p.Total != 1 {
		t.Fatalf("by resource: %+v", p)
	}
	var be *service.BadRequestError
	if _, err := s.List(ctx, repository.StagingQuery{Status: "bogus"}); !errors.As(err, &be) {
		t.Fatalf("bad status: %v", err)
	}
}

func TestConcurrentApproveAppliesOnce(t *testing.T) {
	s, _, env, ctx := setup(t)
	it := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":"x"}`)
	const n = 4
	errs := make(chan error, n)
	for i := 0; i < n; i++ {
		go func() { _, err := s.Approve(ctx, it.ID); errs <- err }()
	}
	ok := 0
	for i := 0; i < n; i++ {
		if err := <-errs; err == nil {
			ok++
		} else if !errors.Is(err, service.ErrConflict) {
			t.Errorf("unexpected error: %v", err)
		}
	}
	if ok != 1 || prodCount(env, "monster") != 1 {
		t.Fatalf("approved %d times, rows=%d", ok, prodCount(env, "monster"))
	}
}

func TestCreate(t *testing.T) {
	s, _, env, ctx := setup(t)
	s.Media = repository.Media{Table: env.Config.DB.AdminName + ".media_asset"}
	asset := &model.MediaAsset{Kind: "image", ObjectKey: "images/2026/12/04/x.png", Filename: "x.png", ContentType: "image/png", SizeBytes: 10, CreatedByEmail: "owner@example.com"}
	if err := s.Media.Create(env.Conns.Write, asset); err != nil {
		t.Fatal(err)
	}

	it, err := s.Create(ctx, staging.CreateInput{
		JobID: "job-1", Resource: "monster", MediaID: &asset.ID,
		Extracted: []byte(`{"monster_id":"m1","name":"リオレウス"}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	if it.ID == 0 || it.Status != model.StagingPending || it.Operation != model.OpCreate || it.JobID != "job-1" ||
		it.MediaID == nil || *it.MediaID != asset.ID || it.ValidationErrors != nil {
		t.Fatalf("created: %+v", it)
	}
	if n := prodCount(env, "monster"); n != 0 {
		t.Fatalf("create must not touch production: %d", n)
	}

	// 形式の誤りは拒否せず validation_errors に残す
	it, err = s.Create(ctx, staging.CreateInput{JobID: "job-1", Resource: "monster", Extracted: []byte(`{"name":"x"}`)})
	if err != nil || it.ValidationErrors == nil || it.MediaID != nil {
		t.Fatalf("invalid payload: %+v %v", it, err)
	}
}

func TestCreateRejects(t *testing.T) {
	s, _, env, ctx := setup(t)
	s.Media = repository.Media{Table: env.Config.DB.AdminName + ".media_asset"}
	missing := uint64(999)
	cases := map[string]struct {
		in      staging.CreateInput
		wantErr any // *service.ValidationError / *service.BadRequestError
	}{
		"no job":           {staging.CreateInput{Resource: "monster", Extracted: []byte(`{}`)}, &service.ValidationError{}},
		"unknown media":    {staging.CreateInput{JobID: "j", Resource: "monster", MediaID: &missing, Extracted: []byte(`{}`)}, &service.ValidationError{}},
		"unknown resource": {staging.CreateInput{JobID: "j", Resource: "nope", Extracted: []byte(`{}`)}, &service.BadRequestError{}},
		"update no target": {staging.CreateInput{JobID: "j", Resource: "monster", Operation: "update", Extracted: []byte(`{}`)}, &service.BadRequestError{}},
		"not an object":    {staging.CreateInput{JobID: "j", Resource: "monster", Extracted: []byte(`[1]`)}, &service.BadRequestError{}},
		"null":             {staging.CreateInput{JobID: "j", Resource: "monster", Extracted: []byte(`null`)}, &service.BadRequestError{}},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := s.Create(ctx, tc.in)
			var ve *service.ValidationError
			var be *service.BadRequestError
			switch tc.wantErr.(type) {
			case *service.ValidationError:
				if !errors.As(err, &ve) {
					t.Fatalf("err = %v, want ValidationError", err)
				}
			default:
				if !errors.As(err, &be) {
					t.Fatalf("err = %v, want BadRequestError", err)
				}
			}
		})
	}
	if _, err := s.Create(context.Background(), staging.CreateInput{JobID: "j", Resource: "monster", Extracted: []byte(`{}`)}); !errors.Is(err, service.ErrNoActor) {
		t.Fatalf("without actor: %v", err)
	}
	items, total, _ := s.Repo.List(env.Conns.Read, repository.StagingQuery{})
	if total != 0 || len(items) != 0 {
		t.Fatalf("rejected requests must not be stored: %d", total)
	}
}

func TestSaveCorrected(t *testing.T) {
	s, _, env, ctx := setup(t)
	// 抽出した値は必須の name が空（検証エラーを持つ候補）
	it := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":""}`)
	if it.ValidationErrors == nil {
		t.Fatal("extracted payload should have validation errors")
	}

	got, err := s.SaveCorrected(ctx, it.ID, json.RawMessage(`{"monster_id":"m1","name":"修正後のモンスター"}`))
	if err != nil {
		t.Fatal(err)
	}
	if got.Corrected == nil || got.ValidationErrors != nil || got.Status != model.StagingPending {
		t.Fatalf("corrected item: %+v", got)
	}
	if orig, err := s.Get(ctx, it.ID); err != nil || got.Extracted != orig.Extracted {
		t.Errorf("extracted must stay as the model returned it: %s (%v)", got.Extracted, err)
	}

	// 修正後の値の検証エラーは、保存はしたうえで validation_errors に入る
	got, err = s.SaveCorrected(ctx, it.ID, json.RawMessage(`{"monster_id":"m1","name":"ok","unknown_field":"x"}`))
	if err != nil || got.ValidationErrors == nil {
		t.Fatalf("invalid correction must be saved with errors: %+v %v", got, err)
	}

	// 承認は、修正後の値を本番へ反映する
	if _, err := s.SaveCorrected(ctx, it.ID, json.RawMessage(`{"monster_id":"m1","name":"承認される名前"}`)); err != nil {
		t.Fatal(err)
	}
	approved, err := s.Approve(ctx, it.ID)
	if err != nil {
		t.Fatal(err)
	}
	var name string
	if err := env.Conns.Read.Table("monster").Select("name").Where("id = ?", *approved.AppliedID).Scan(&name).Error; err != nil || name != "承認される名前" {
		t.Fatalf("applied name = %q (%v)", name, err)
	}
	// 承認後は修正できない
	if _, err := s.SaveCorrected(ctx, it.ID, json.RawMessage(`{"name":"x"}`)); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("correct after approve: %v", err)
	}
}

func TestSaveCorrectedNullRevertsToExtracted(t *testing.T) {
	s, _, _, ctx := setup(t)
	it := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":"抽出値"}`)
	if _, err := s.SaveCorrected(ctx, it.ID, json.RawMessage(`{"monster_id":"m1","name":""}`)); err != nil {
		t.Fatal(err)
	}
	got, err := s.SaveCorrected(ctx, it.ID, json.RawMessage(`null`))
	if err != nil || got.Corrected != nil || got.ValidationErrors != nil || got.Payload() != got.Extracted {
		t.Fatalf("reverted item: %+v %v", got, err)
	}
}

func TestSaveCorrectedRejectsBadInput(t *testing.T) {
	s, _, _, ctx := setup(t)
	it := submit(t, s, ctx, "monster", `{"monster_id":"m1","name":"a"}`)
	for name, body := range map[string]string{"配列": `[1]`, "文字列": `"x"`, "壊れた JSON": `{"a"`} {
		t.Run(name, func(t *testing.T) {
			var ve *service.ValidationError
			if _, err := s.SaveCorrected(ctx, it.ID, json.RawMessage(body)); !errors.As(err, &ve) || ve.Fields[0].Field != "corrected" {
				t.Fatalf("err = %v", err)
			}
		})
	}
	if _, err := s.SaveCorrected(ctx, 99999, json.RawMessage(`{}`)); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("missing: %v", err)
	}
	if _, err := s.SaveCorrected(context.Background(), it.ID, json.RawMessage(`{}`)); !errors.Is(err, service.ErrNoActor) {
		t.Fatalf("no actor: %v", err)
	}
}

func TestSubmitBatchIsAtomic(t *testing.T) {
	s, _, env, ctx := setup(t)
	good := &model.StagingItem{JobID: "j", Resource: "monster", Extracted: `{"monster_id":"m1","name":"a"}`}
	bad := &model.StagingItem{JobID: "j", Resource: "monster", Extracted: `[1]`} // JSON オブジェクトでない
	if err := s.SubmitBatch(ctx, []*model.StagingItem{good, bad}, nil); err == nil {
		t.Fatal("a bad item must fail the batch")
	}
	var n int64
	env.Conns.Read.Table(env.Config.DB.AdminName + ".staging_item").Count(&n)
	if n != 0 {
		t.Fatalf("nothing may be saved when the batch fails: %d", n)
	}

	// after が失敗しても、登録した候補はロールバックされる
	boom := errors.New("boom")
	g2 := &model.StagingItem{JobID: "j", Resource: "monster", Extracted: `{"monster_id":"m2","name":"b"}`}
	if err := s.SubmitBatch(ctx, []*model.StagingItem{g2}, func(*gorm.DB) error { return boom }); !errors.Is(err, boom) {
		t.Fatalf("err = %v", err)
	}
	env.Conns.Read.Table(env.Config.DB.AdminName + ".staging_item").Count(&n)
	if n != 0 {
		t.Fatalf("rollback expected, got %d rows", n)
	}
}
