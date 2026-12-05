package extract_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"strconv"
	"sync"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

type rig struct {
	t       *testing.T
	env     *testdb.Env
	svc     *extract.Service
	worker  *extract.Worker
	stg     *staging.Service
	fake    *extract.Fake
	fetcher *extract.FakeFetcher
	media   repository.Media
	ctx     context.Context
	now     time.Time
}

func opts() config.Extract {
	return config.Extract{
		Concurrency: 2, PollInterval: 10 * time.Millisecond, Timeout: time.Minute, MaxAttempts: 3, DailyLimit: 100,
		MaxInputBytes: 1 << 20, ShutdownGrace: time.Minute, RetryBackoff: time.Millisecond,
		HeartbeatEvery: 20 * time.Millisecond, StaleAfter: time.Minute,
	}
}

func newRig(t *testing.T, mut func(*config.Extract)) *rig {
	t.Helper()
	env := testdb.New(t)
	admin := env.Config.DB.AdminName
	o := opts()
	if mut != nil {
		mut(&o)
	}
	fake := &extract.Fake{}
	fetcher := &extract.FakeFetcher{Objects: map[string][]byte{}}
	mediaRepo := repository.Media{Table: admin + ".media_asset"}
	svc := extract.NewService(extract.Service{
		Conns: env.Conns, Jobs: repository.Jobs{Table: admin + ".extraction_job"}, Media: mediaRepo,
		Staging: repository.Staging{Table: admin + ".staging_item"}, Extractor: fake, Fetcher: fetcher,
		DailyLimit: o.DailyLimit, MaxInputBytes: o.MaxInputBytes,
	})
	data := &service.Data{Conns: env.Conns, Audit: audit.NewRecorder(admin)}
	stg := &staging.Service{Conns: env.Conns, Repo: repository.Staging{Table: admin + ".staging_item"}, Media: mediaRepo, Data: data}
	r := &rig{t: t, env: env, svc: svc, stg: stg, fake: fake, fetcher: fetcher, media: mediaRepo, now: time.Date(2026, 12, 5, 9, 0, 0, 0, time.UTC),
		ctx: audit.WithActor(t.Context(), audit.Actor{Sub: "sub-owner", Email: "owner@example.com"})}
	svc.SetClock(func() time.Time { return r.now })
	r.worker = &extract.Worker{Svc: svc, Staging: stg, Opts: o, Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	return r
}

// addMedia は素材のメタデータと、R2 上の実体（Fetcher のオブジェクト）を用意する。
func (r *rig) addMedia(kind, contentType string, body []byte) *model.MediaAsset {
	r.t.Helper()
	key := kind + "s/2026/12/05/" + strconv.Itoa(len(r.fetcher.Objects)) + ".bin"
	a := &model.MediaAsset{Kind: kind, ObjectKey: key, Filename: "f", ContentType: contentType, SizeBytes: int64(len(body)), CreatedByEmail: "owner@example.com"}
	if err := r.media.Create(r.env.Conns.Write, a); err != nil {
		r.t.Fatal(err)
	}
	r.fetcher.Objects[key] = body
	return a
}

func (r *rig) newJob(resource string) *extract.JobView {
	r.t.Helper()
	a := r.addMedia(model.MediaImage, "image/png", []byte("png"))
	v, err := r.svc.Create(r.ctx, extract.CreateInput{MediaID: a.ID, Resource: resource})
	if err != nil {
		r.t.Fatal(err)
	}
	return v
}

func (r *rig) runOnce() {
	r.t.Helper()
	ran, err := r.worker.RunOnce(r.ctx)
	if err != nil || !ran {
		r.t.Fatalf("RunOnce = %v, %v", ran, err)
	}
}

func (r *rig) job(id uint64) *extract.JobView {
	r.t.Helper()
	v, err := r.svc.Get(r.ctx, id)
	if err != nil {
		r.t.Fatal(err)
	}
	return v
}

func (r *rig) stagingOf(id uint64) []model.StagingItem {
	r.t.Helper()
	items, _, err := repository.Staging{Table: r.env.Config.DB.AdminName + ".staging_item"}.List(r.env.Conns.Read, repository.StagingQuery{JobID: strconv.FormatUint(id, 10), PageSize: 100})
	if err != nil {
		r.t.Fatal(err)
	}
	return items
}

func respond(text string) func(context.Context, extract.Input) (*extract.Output, error) {
	return func(context.Context, extract.Input) (*extract.Output, error) {
		return &extract.Output{Text: text, Usage: extract.Usage{InputTokens: 100, OutputTokens: 20}}, nil
	}
}

const twoMonsters = `{"candidates":[{"monster_id":"m1","name":"リオレウス","element":"火"},{"name":"リオレイア"}]}`

func TestWorker_ExtractsAndRegistersCandidatesInStaging(t *testing.T) {
	r := newRig(t, nil)
	r.fake.Respond = respond(twoMonsters)
	v := r.newJob("monster")
	if v.Status != model.JobUploaded || v.Job.Model != "gemini-4-hydrogen" || v.Media == nil {
		t.Fatalf("new job: %+v", v)
	}

	r.runOnce()

	got := r.job(v.Job.ID)
	if got.Status != model.JobExtracted || got.Job.Candidates != 2 || got.Pending != 2 || got.Job.Attempts != 1 || got.Job.FailureReason != nil {
		t.Fatalf("job after run: %+v", got)
	}
	if got.Job.InputTokens == nil || *got.Job.InputTokens != 100 || got.Job.FinishedAt == nil {
		t.Errorf("usage / finished_at: %+v", got.Job)
	}
	items := r.stagingOf(v.Job.ID)
	if len(items) != 2 {
		t.Fatalf("staging items = %d", len(items))
	}
	for _, it := range items {
		if it.Status != model.StagingPending || it.Resource != "monster" || it.MediaID == nil || *it.MediaID != v.Job.MediaID || it.Operation != model.OpCreate {
			t.Errorf("staging item: %+v", it)
		}
	}
	// 必須の name があり、monster_id が無い 2 件目は、検証エラーを持ったまま候補に残る（捨てない）
	var withErr int
	for _, it := range items {
		if it.ValidationErrors != nil {
			withErr++
		}
	}
	if withErr != 1 {
		t.Errorf("candidates with validation errors = %d, want 1", withErr)
	}
	// モデルへは、素材・プロンプト・導出したスキーマが渡る
	call := r.fake.Calls[0]
	if call.Media.ContentType != "image/png" || string(call.Media.Data) != "png" || call.Schema == nil || call.Instruction == "" {
		t.Errorf("extractor input: %+v", call)
	}
}

func TestWorker_RegisteredAndRejectedAreDerivedFromCandidates(t *testing.T) {
	r := newRig(t, nil)
	r.fake.Respond = respond(`{"candidates":[{"monster_id":"m1","name":"a"},{"monster_id":"m2","name":"b"}]}`)
	v := r.newJob("monster")
	r.runOnce()
	items := r.stagingOf(v.Job.ID)

	if _, err := r.stg.Approve(r.ctx, items[0].ID); err != nil {
		t.Fatal(err)
	}
	if got := r.job(v.Job.ID); got.Status != model.JobExtracted || got.Pending != 1 || got.Registered != 1 {
		t.Fatalf("half reviewed: %+v", got)
	}
	if _, err := r.stg.Reject(r.ctx, items[1].ID, "x"); err != nil {
		t.Fatal(err)
	}
	if got := r.job(v.Job.ID); got.Status != model.JobRegistered || got.Pending != 0 {
		t.Fatalf("all reviewed: %+v", got)
	}

	v2 := r.newJob("monster")
	r.fake.Respond = respond(`{"candidates":[{"monster_id":"m3","name":"c"}]}`)
	r.runOnce()
	if _, err := r.stg.Reject(r.ctx, r.stagingOf(v2.Job.ID)[0].ID, ""); err != nil {
		t.Fatal(err)
	}
	if got := r.job(v2.Job.ID); got.Status != model.JobRejected {
		t.Fatalf("all rejected: %+v", got)
	}

	// 一覧は導出した状態で絞れる
	for status, want := range map[string]uint64{model.JobRegistered: v.Job.ID, model.JobRejected: v2.Job.ID} {
		page, err := r.svc.List(r.ctx, extract.ListQuery{Status: status})
		if err != nil || len(page.Items) != 1 || page.Items[0].Job.ID != want || page.Total != 1 {
			t.Fatalf("list %s: %+v %v", status, page, err)
		}
	}
	if page, _ := r.svc.List(r.ctx, extract.ListQuery{Status: model.JobExtracted}); len(page.Items) != 0 {
		t.Fatalf("no job is waiting for review: %+v", page)
	}
}

func TestWorker_Failures(t *testing.T) {
	cases := []struct {
		name       string
		respond    func(context.Context, extract.Input) (*extract.Output, error)
		fetchErr   error
		bigMedia   bool
		wantReason string
		wantCalls  int
		wantStatus string
	}{
		{"永続的なエラーは再試行しない", func(context.Context, extract.Input) (*extract.Output, error) {
			return nil, &extract.Failure{Reason: "Vertex AI が入力を受け付けませんでした"}
		}, nil, false, "受け付けませんでした", 1, model.JobFailed},
		{"一時的なエラーは上限まで再試行して失敗にする", func(context.Context, extract.Input) (*extract.Output, error) {
			return nil, &extract.Failure{Reason: "クォータ超過", Retryable: true}
		}, nil, false, "クォータ超過", 3, model.JobFailed},
		{"JSON でない出力は再試行して失敗にする", respond("not json"), nil, false, "出力スキーマに合いません", 3, model.JobFailed},
		{"候補 0 件は失敗にする", respond(`{"candidates":[]}`), nil, false, "候補 0 件", 1, model.JobFailed},
		{"R2 から取得できない", respond(twoMonsters), errors.New("boom"), false, "R2 から素材を取得できませんでした", 0, model.JobFailed},
		{"R2 にオブジェクトがない", respond(twoMonsters), extract.ErrNotFound, false, "R2 にありません", 0, model.JobFailed},
		{"取得時にサイズ上限を超えていた", respond(twoMonsters), nil, true, "大きすぎます", 0, model.JobFailed},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := newRig(t, nil)
			r.fake.Respond = c.respond
			v := r.newJob("monster")
			if c.bigMedia { // メタデータの申告は小さいが、実体は上限を超えている
				a, _ := r.media.Get(r.env.Conns.Read, v.Job.MediaID)
				r.fetcher.Objects[a.ObjectKey] = make([]byte, 2<<20)
			}
			r.fetcher.Err = c.fetchErr
			r.runOnce()

			got := r.job(v.Job.ID)
			if got.Status != c.wantStatus || got.Job.FailureReason == nil || !contains(*got.Job.FailureReason, c.wantReason) {
				t.Fatalf("job: status=%s reason=%v", got.Status, got.Job.FailureReason)
			}
			if r.fake.CallCount() != c.wantCalls {
				t.Errorf("extractor calls = %d, want %d", r.fake.CallCount(), c.wantCalls)
			}
			if n := len(r.stagingOf(v.Job.ID)); n != 0 {
				t.Errorf("a failed job must not leave candidates, got %d", n)
			}
		})
	}
}

func contains(s, sub string) bool {
	return len(sub) == 0 || (len(s) >= len(sub) && indexOf(s, sub) >= 0)
}

func indexOf(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}

func TestWorker_TransientErrorThenSuccess(t *testing.T) {
	r := newRig(t, nil)
	calls := 0
	r.fake.Respond = func(ctx context.Context, in extract.Input) (*extract.Output, error) {
		calls++
		if calls < 3 {
			return nil, &extract.Failure{Reason: "一時的", Retryable: true}
		}
		return respond(twoMonsters)(ctx, in)
	}
	var waits []time.Duration
	extract.SetSleep(r.worker, func(_ context.Context, d time.Duration) error { waits = append(waits, d); return nil })
	v := r.newJob("monster")
	r.runOnce()
	if got := r.job(v.Job.ID); got.Status != model.JobExtracted || got.Job.Candidates != 2 {
		t.Fatalf("job: %+v", got)
	}
	if len(waits) != 2 || waits[1] != 2*waits[0] {
		t.Errorf("backoff must double: %v", waits)
	}
}

func TestService_RetryOnlyFailedJobs(t *testing.T) {
	r := newRig(t, nil)
	r.fake.Respond = func(context.Context, extract.Input) (*extract.Output, error) {
		return nil, &extract.Failure{Reason: "壊れた入力"}
	}
	v := r.newJob("monster")

	if _, err := r.svc.Retry(r.ctx, v.Job.ID); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("retry of a queued job: %v", err)
	}
	r.runOnce()
	if r.job(v.Job.ID).Status != model.JobFailed {
		t.Fatal("job should have failed")
	}

	r.fake.Respond = respond(twoMonsters)
	re, err := r.svc.Retry(r.ctx, v.Job.ID)
	if err != nil || re.Status != model.JobUploaded || re.Job.FailureReason != nil {
		t.Fatalf("retry: %+v %v", re, err)
	}
	r.runOnce()
	if got := r.job(v.Job.ID); got.Status != model.JobExtracted || got.Job.Attempts != 2 {
		t.Fatalf("after retry: %+v", got)
	}
	if _, err := r.svc.Retry(r.ctx, v.Job.ID); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("retry of an extracted job: %v", err)
	}
	if _, err := r.svc.Retry(r.ctx, 99999); !errors.Is(err, service.ErrNotFound) {
		t.Fatalf("retry of a missing job: %v", err)
	}
}

func TestService_CreateValidation(t *testing.T) {
	r := newRig(t, nil)
	png := r.addMedia(model.MediaImage, "image/png", []byte("x"))
	gif := r.addMedia(model.MediaImage, "image/gif", []byte("x"))
	big := r.addMedia(model.MediaVideo, "video/mp4", []byte("x"))
	big.SizeBytes = 2 << 20 // 申告サイズが上限（1 MiB）を超える
	if err := r.env.Conns.Write.Table(r.env.Config.DB.AdminName+".media_asset").Where("id = ?", big.ID).Update("size_bytes", big.SizeBytes).Error; err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name  string
		in    extract.CreateInput
		field string
	}{
		{"未知のデータ種別", extract.CreateInput{MediaID: png.ID, Resource: "nope"}, "resource"},
		{"存在しない素材", extract.CreateInput{MediaID: 99999, Resource: "monster"}, "mediaId"},
		{"gif は扱えない", extract.CreateInput{MediaID: gif.ID, Resource: "monster"}, "mediaId"},
		{"サイズ上限超え", extract.CreateInput{MediaID: big.ID, Resource: "monster"}, "mediaId"},
		{"note が長すぎる", extract.CreateInput{MediaID: png.ID, Resource: "monster", Note: string(make([]rune, 501))}, "note"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, err := r.svc.Create(r.ctx, c.in)
			var ve *service.ValidationError
			if !errors.As(err, &ve) || ve.Fields[0].Field != c.field {
				t.Fatalf("err = %v, want validation error on %s", err, c.field)
			}
		})
	}
	if _, err := r.svc.Create(t.Context(), extract.CreateInput{MediaID: png.ID, Resource: "monster"}); !errors.Is(err, service.ErrNoActor) {
		t.Fatalf("no actor: %v", err)
	}
}

func TestService_UnavailableWhenNotConfigured(t *testing.T) {
	r := newRig(t, nil)
	for name, mut := range map[string]func(){
		"Vertex AI 未設定": func() { r.svc.Extractor = nil },
		"R2 未設定":        func() { r.svc.Fetcher = nil },
	} {
		t.Run(name, func(t *testing.T) {
			saved := [2]any{r.svc.Extractor, r.svc.Fetcher}
			mut()
			defer func() {
				r.svc.Extractor, _ = saved[0].(extract.Extractor)
				r.svc.Fetcher, _ = saved[1].(extract.Fetcher)
			}()
			if r.svc.Available() {
				t.Fatal("must not be available")
			}
			if _, err := r.svc.Create(r.ctx, extract.CreateInput{MediaID: 1, Resource: "monster"}); !errors.Is(err, service.ErrUnavailable) {
				t.Fatalf("create: %v", err)
			}
			if _, err := r.svc.Retry(r.ctx, 1); !errors.Is(err, service.ErrUnavailable) {
				t.Fatalf("retry: %v", err)
			}
			// 一覧・取得は DB だけで動く
			if _, err := r.svc.List(r.ctx, extract.ListQuery{}); err != nil {
				t.Fatalf("list: %v", err)
			}
		})
	}
}

func TestService_DailyLimitSlidesWith24Hours(t *testing.T) {
	r := newRig(t, func(o *config.Extract) { o.DailyLimit = 2 })
	r.fake.Respond = func(context.Context, extract.Input) (*extract.Output, error) {
		return nil, &extract.Failure{Reason: "x"}
	}
	a := r.newJob("monster")
	r.newJob("monster")
	media := r.addMedia(model.MediaImage, "image/png", []byte("x"))
	create := func() error {
		_, err := r.svc.Create(r.ctx, extract.CreateInput{MediaID: media.ID, Resource: "monster"})
		return err
	}
	if err := create(); !errors.Is(err, service.ErrRateLimited) {
		t.Fatalf("third job in a day: %v", err)
	}

	// すでに数えているジョブの再試行は、上限いっぱいでも通る（同じジョブは 1 件）
	r.runOnce() // a が失敗する
	if _, err := r.svc.Retry(r.ctx, a.Job.ID); err != nil {
		t.Fatalf("retry of a counted job: %v", err)
	}
	r.runOnce()

	// 24 時間たつと窓から外れて、再び作れる。窓の外の失敗ジョブを戻すときは新規と同じに数える
	r.now = r.now.Add(24*time.Hour + time.Minute)
	if err := create(); err != nil {
		t.Fatalf("after 24h: %v", err)
	}
	if err := create(); err != nil {
		t.Fatalf("after 24h (2): %v", err)
	}
	if _, err := r.svc.Retry(r.ctx, a.Job.ID); !errors.Is(err, service.ErrRateLimited) {
		t.Fatalf("retry of an old job beyond the limit: %v", err)
	}
}

func TestService_RetryIsCappedPerJob(t *testing.T) {
	r := newRig(t, func(o *config.Extract) { o.DailyLimit = 100 })
	r.fake.Respond = func(context.Context, extract.Input) (*extract.Output, error) {
		return nil, &extract.Failure{Reason: "x"}
	}
	v := r.newJob("monster")
	for run := 1; run <= 5; run++ {
		r.runOnce()
		if run < 5 {
			if _, err := r.svc.Retry(r.ctx, v.Job.ID); err != nil {
				t.Fatalf("retry after run %d: %v", run, err)
			}
		}
	}
	if _, err := r.svc.Retry(r.ctx, v.Job.ID); !errors.Is(err, service.ErrConflict) {
		t.Fatalf("the 6th run must be refused: %v", err)
	}
}

func TestWorker_RecoversStaleExtractingJobs(t *testing.T) {
	r := newRig(t, nil)
	r.fake.Respond = respond(twoMonsters)
	v := r.newJob("monster")
	jobs := repository.Jobs{Table: r.env.Config.DB.AdminName + ".extraction_job"}
	w := r.env.Conns.Write

	// プロセスが落ちて、抽出中のまま heartbeat が途絶えたジョブ
	if ok, err := jobs.Claim(w, v.Job.ID, r.now.Add(-10*time.Minute)); err != nil || !ok {
		t.Fatalf("claim: %v %v", ok, err)
	}
	if ok, _ := jobs.Claim(w, v.Job.ID, r.now); ok {
		t.Fatal("a job already being extracted must not be claimed twice")
	}
	if n, err := jobs.RecoverStale(w, r.now.Add(-time.Minute), r.now); err != nil || n != 1 {
		t.Fatalf("recover: %d %v", n, err)
	}
	if r.job(v.Job.ID).Status != model.JobUploaded {
		t.Fatal("a stale job must go back to uploaded")
	}

	// 生きているジョブ（heartbeat が新しい）は触らない
	if ok, _ := jobs.Claim(w, v.Job.ID, r.now); !ok {
		t.Fatal("claim")
	}
	if n, _ := jobs.RecoverStale(w, r.now.Add(-time.Minute), r.now); n != 0 {
		t.Fatalf("a live job must not be recovered: %d", n)
	}
	if err := jobs.Heartbeat(w, v.Job.ID, r.now); err != nil {
		t.Fatal(err)
	}
}

// 回収されて別のワーカーが持っているジョブの結果は、古いワーカーが登録しない（二重登録しない）。
func TestWorker_DropsResultWhenTheJobWasTakenOver(t *testing.T) {
	r := newRig(t, nil)
	jobs := repository.Jobs{Table: r.env.Config.DB.AdminName + ".extraction_job"}
	v := r.newJob("monster")
	r.fake.Respond = func(ctx context.Context, in extract.Input) (*extract.Output, error) {
		// 抽出している最中に、別のワーカーに回収される（待機に戻される）
		if err := r.env.Conns.Write.Table(jobs.Table).Where("id = ?", v.Job.ID).Update("status", model.JobUploaded).Error; err != nil {
			t.Error(err)
		}
		return respond(twoMonsters)(ctx, in)
	}
	r.runOnce()
	if got := r.job(v.Job.ID); got.Status != model.JobUploaded || len(r.stagingOf(v.Job.ID)) != 0 {
		t.Fatalf("job must stay queued without candidates: %+v, items=%d", got, len(r.stagingOf(v.Job.ID)))
	}
}

func TestWorker_RunProcessesQueuedJobsAndShutsDownGracefully(t *testing.T) {
	r := newRig(t, nil)
	started := make(chan struct{})
	release := make(chan struct{})
	r.fake.Respond = func(ctx context.Context, in extract.Input) (*extract.Output, error) {
		close(started)
		<-release
		return respond(twoMonsters)(ctx, in)
	}
	v := r.newJob("monster")

	runCtx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); r.worker.Run(runCtx) }()

	<-started // 実行中に終了を要求する
	cancel()
	select {
	case <-done:
		t.Fatal("Run must wait for the running job within the grace period")
	default:
	}
	close(release)
	<-done

	if got := r.job(v.Job.ID); got.Status != model.JobExtracted || got.Job.Candidates != 2 {
		t.Fatalf("a running job must finish before shutdown: %+v", got)
	}
}

func TestWorker_RunRequeuesJobsThatOutlastTheShutdownGrace(t *testing.T) {
	r := newRig(t, func(o *config.Extract) { o.ShutdownGrace = 10 * time.Millisecond })
	started := make(chan struct{})
	r.fake.Respond = func(ctx context.Context, _ extract.Input) (*extract.Output, error) {
		close(started)
		<-ctx.Done() // 猶予が過ぎると中断される
		return nil, ctx.Err()
	}
	v := r.newJob("monster")

	runCtx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); r.worker.Run(runCtx) }()
	<-started
	cancel()
	<-done

	got := r.job(v.Job.ID)
	if got.Status != model.JobUploaded || got.Job.FailureReason != nil {
		t.Fatalf("an interrupted job must go back to the queue, not fail: %+v", got)
	}
}

func TestWorker_RunLimitsConcurrency(t *testing.T) {
	r := newRig(t, func(o *config.Extract) { o.Concurrency = 2 })
	var (
		mu        sync.Mutex
		active    int
		maxActive int
	)
	started := make(chan struct{}, 10)
	release := make(chan struct{})
	r.fake.Respond = func(ctx context.Context, in extract.Input) (*extract.Output, error) {
		mu.Lock()
		active++
		maxActive = max(maxActive, active)
		mu.Unlock()
		started <- struct{}{}
		<-release
		mu.Lock()
		active--
		mu.Unlock()
		return respond(`{"candidates":[{"monster_id":"m","name":"n"}]}`)(ctx, in)
	}
	ids := []uint64{r.newJob("monster").Job.ID, r.newJob("monster").Job.ID, r.newJob("monster").Job.ID}

	runCtx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	go func() { defer close(done); r.worker.Run(runCtx) }()
	<-started
	<-started // 2 件が同時に動いている。3 件目は枠が空くまで始まらない
	mu.Lock()
	if active != 2 {
		t.Errorf("active = %d, want 2", active)
	}
	mu.Unlock()
	close(release)
	<-started // 枠が空いて 3 件目が始まる
	cancel()
	<-done

	if maxActive > 2 {
		t.Errorf("max concurrent = %d, want <= 2", maxActive)
	}
	for _, id := range ids {
		if got := r.job(id); got.Status != model.JobExtracted {
			t.Errorf("job %d: %s", id, got.Status)
		}
	}
}
