package app_test

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/app"
	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

// 設定から組み立てる経路で、署名つきのリクエストが DB まで届くこと。
func TestNewFromConfig(t *testing.T) {
	env := testdb.New(t)
	a, err := app.New(env.Config, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = a.Close() }()

	const target = "/api/admin/health"
	now := time.Now()
	req := httptest.NewRequest(http.MethodGet, target, nil)
	req.Header.Set(middleware.HeaderSub, "sub-owner")
	req.Header.Set(middleware.HeaderEmail, "owner@example.com")
	req.Header.Set(middleware.HeaderTimestamp, strconv.FormatInt(now.Unix(), 10))
	req.Header.Set(middleware.HeaderSignature, middleware.Sign(env.Config.Auth.SharedSecret, now, "sub-owner", "owner@example.com", http.MethodGet, target))
	rec := httptest.NewRecorder()
	a.Server.Handler().ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}
}

// Vertex AI と R2 の設定があるときだけ抽出が使え、StartWorker がジョブを処理して、止めると実行中のジョブを待つ。
func TestStartWorkerRunsQueuedJobs(t *testing.T) {
	env := testdb.New(t)
	cfg := env.Config
	cfg.R2 = config.R2{AccountID: "acct", AccessKeyID: "k", SecretAccessKey: "s", Bucket: "b", UploadExpiry: time.Minute, ViewExpiry: time.Minute, MaxImageBytes: 1 << 20, MaxVideoBytes: 1 << 20}
	cfg.Vertex = config.Vertex{Project: "proj", Location: "global", Model: "gemini-4-hydrogen"}
	cfg.Extract = config.Extract{
		Concurrency: 1, PollInterval: 10 * time.Millisecond, Timeout: time.Minute, MaxAttempts: 1, DailyLimit: 10, MaxInputBytes: 1 << 20,
		ShutdownGrace: time.Minute, RetryBackoff: time.Millisecond, HeartbeatEvery: 20 * time.Millisecond, StaleAfter: time.Minute,
	}
	a := app.Build(env.Conns, cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if !a.Extract.Available() {
		t.Fatal("extraction must be available when Vertex AI and R2 are configured")
	}
	started := make(chan struct{})
	a.Extract.Extractor = &extract.Fake{Respond: func(context.Context, extract.Input) (*extract.Output, error) {
		close(started)
		return &extract.Output{Text: `{"candidates":[{"monster_id":"m1","name":"a"}]}`}, nil
	}}
	a.Extract.Fetcher = &extract.FakeFetcher{Objects: map[string][]byte{"images/a.png": []byte("png")}}

	ctx := audit.WithActor(t.Context(), audit.Actor{Sub: "sub-owner", Email: "owner@example.com"})
	asset := &model.MediaAsset{Kind: model.MediaImage, ObjectKey: "images/a.png", Filename: "a.png", ContentType: "image/png", SizeBytes: 3, CreatedByEmail: "owner@example.com"}
	if err := (repository.Media{Table: cfg.DB.AdminName + ".media_asset"}).Create(env.Conns.Write, asset); err != nil {
		t.Fatal(err)
	}
	stop := a.StartWorker(t.Context())
	job, err := a.Extract.Create(ctx, extract.CreateInput{MediaID: asset.ID, Resource: "monster"})
	if err != nil {
		t.Fatal(err)
	}
	<-started
	stop() // 実行中のジョブの完了を待ってから戻る

	got, err := a.Extract.Get(ctx, job.Job.ID)
	if err != nil || got.Status != model.JobExtracted || got.Job.Candidates != 1 {
		t.Fatalf("job after stop: %+v %v", got, err)
	}
}

func TestExtractionIsUnavailableWithoutVertexOrR2(t *testing.T) {
	env := testdb.New(t)
	a := app.Build(env.Conns, env.Config, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if a.Extract.Available() {
		t.Fatal("extraction must not be available without configuration")
	}
	a.StartWorker(t.Context())() // 何も起動しない
}
