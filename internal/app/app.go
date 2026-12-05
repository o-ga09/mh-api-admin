// Package app は設定から依存を組み立てる。
//
// route.go（app/api/admin/**/route.go）が使う入口。Admin() が環境変数から遅延初期化した共有の Server を返す。
// next start / standalone では全 route.go が 1 つの Go プロセスにまとまり、Admin() の初期化はプロセスごとに 1 回。
//
// DB 接続は遅延して張られるので、起動時に DB が落ちていても生成は失敗しない。
package app

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/health"
	"github.com/o-ga09/mh-api-admin/internal/httpapi"
	"github.com/o-ga09/mh-api-admin/internal/media"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

type App struct {
	Conns   *db.Conns
	Data    *service.Data
	Staging *staging.Service
	Extract *extract.Service
	Worker  *extract.Worker
	Server  *httpapi.Server
}

// New は環境変数などの設定から依存を組み立てる。
func New(cfg config.Config, log *slog.Logger) (*App, error) {
	conns, err := db.Open(cfg.DB)
	if err != nil {
		return nil, err
	}
	return Build(conns, cfg, log), nil
}

// Build は既存の接続から組み立てる（テスト用にも使う）。
func Build(conns *db.Conns, cfg config.Config, log *slog.Logger) *App {
	admin := cfg.DB.AdminName
	data := &service.Data{Conns: conns, Audit: audit.NewRecorder(admin)}
	mediaRepo := repository.Media{Table: admin + ".media_asset"}
	stg := &staging.Service{Conns: conns, Repo: repository.Staging{Table: admin + ".staging_item"}, Media: mediaRepo, Data: data}
	var presigner media.Presigner // R2 が未設定なら nil（素材の API は 503）
	if cfg.R2.Enabled() {
		presigner = media.NewS3Presigner(cfg.R2)
	}
	med := media.New(conns, mediaRepo, presigner, media.Options{
		UploadExpiry: cfg.R2.UploadExpiry, ViewExpiry: cfg.R2.ViewExpiry,
		MaxBytes: map[string]int64{model.MediaImage: cfg.R2.MaxImageBytes, model.MediaVideo: cfg.R2.MaxVideoBytes},
	})
	ext := newExtract(conns, cfg, admin, mediaRepo)
	worker := &extract.Worker{Svc: ext, Staging: stg, Opts: cfg.Extract, Log: log}
	aud := &service.AuditList{Conns: conns, Repo: repository.Audit{Table: admin + ".audit_log"}}
	auth := &middleware.HMACAuth{
		Secret:        cfg.Auth.SharedSecret,
		AllowedEmails: cfg.Auth.AllowedEmails,
		AllowedSubs:   cfg.Auth.AllowedSubs,
		MaxSkew:       cfg.Auth.MaxSkew,
	}
	srv := httpapi.NewServer(data, stg, aud, med, auth, log)
	srv.Checks = newHealth(data, cfg, log)
	srv.Extract = ext
	return &App{Conns: conns, Data: data, Staging: stg, Extract: ext, Worker: worker, Server: srv}
}

// newExtract は抽出ジョブのサービスを組み立てる。Vertex AI（VERTEX_PROJECT）か R2 が未設定なら Extractor / Fetcher を nil のままにし、
// ジョブの作成・再試行は 503 になる（状態を偽らない）。
func newExtract(conns *db.Conns, cfg config.Config, admin string, mediaRepo repository.Media) *extract.Service {
	svc := extract.Service{
		Conns: conns, Jobs: repository.Jobs{Table: admin + ".extraction_job"}, Media: mediaRepo,
		Staging:    repository.Staging{Table: admin + ".staging_item"},
		DailyLimit: cfg.Extract.DailyLimit, MaxInputBytes: cfg.Extract.MaxInputBytes,
	}
	if cfg.Vertex.Enabled() {
		svc.Extractor = extract.NewVertex(cfg.Vertex)
	}
	if cfg.R2.Enabled() {
		svc.Fetcher = extract.NewR2Fetcher(cfg.R2)
	}
	return extract.NewService(svc)
}

// StartWorker は抽出ワーカーを別の goroutine で動かす。Vertex AI・R2 が未設定なら何もしない。
// 戻り値の stop は、新しいジョブの取得を止め、実行中のジョブを猶予（EXTRACT_SHUTDOWN_GRACE）の間待ってから戻る。
func (a *App) StartWorker(ctx context.Context) (stop func()) {
	if !a.Extract.Available() {
		return func() {}
	}
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() { defer close(done); a.Worker.Run(ctx) }()
	return func() { cancel(); <-done }
}

// newHealth はヘルス取得を組み立てる。R2 は未設定、Kubernetes API はクラスタ外なら nil のままにし、「未設定」「未接続」として表示させる。
func newHealth(data *service.Data, cfg config.Config, log *slog.Logger) *health.Service {
	h := &health.Service{
		DB:        data,
		API:       &health.APIProbe{URL: cfg.Health.APIURL, Client: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}},
		Namespace: cfg.Health.K8sNamespace,
		Opts:      health.Options{TTL: cfg.Health.CacheTTL, Timeout: cfg.Health.Timeout},
	}
	if cfg.R2.Enabled() {
		h.R2 = health.NewS3Bucket(cfg.R2)
	}
	k8s, err := health.InCluster()
	switch {
	case err == nil:
		h.K8s = k8s
	case !errors.Is(err, health.ErrNotInCluster):
		log.Error("health: kubernetes client init failed", slog.Any("err", err))
	}
	return h
}

func (a *App) Close() error { return a.Conns.Close() }

var (
	once   sync.Once
	shared *httpapi.Server
)

// Admin は route.go から使う共有の Server。初回の呼び出しで環境変数から組み立てる。
// 設定が不正なら、全リクエストに 500 を返す Server を返す（詳細はログのみ）。
func Admin() *httpapi.Server {
	once.Do(func() {
		log := slog.New(slog.NewJSONHandler(os.Stderr, nil))
		cfg, err := config.LoadEnv()
		if err != nil {
			log.Error("admin api: invalid configuration", slog.Any("err", err))
			shared = httpapi.Unavailable(err, log)
			return
		}
		a, err := New(cfg, log)
		if err != nil {
			log.Error("admin api: init failed", slog.Any("err", err))
			shared = httpapi.Unavailable(err, log)
			return
		}
		shared = a.Server
		superviseWorker(a, log)
	})
	return shared
}

// superviseWorker は抽出ワーカーを起動し、SIGTERM / SIGINT を受けたら実行中のジョブを待ってから、受けたシグナルを
// 既定の動作（終了）に戻して自分に送り直す。Next.js が Go のプロセスを止めるときは、標準入力を閉じてから 21 秒後に
// SIGKILL するだけで、このシグナルは来ない。その場合に抽出中のまま残ったジョブは、heartbeat が途絶えるので
// 次のプロセスのワーカーが待機に戻して再開する（EXTRACT_STALE_AFTER）。
func superviseWorker(a *App, log *slog.Logger) {
	if !a.Extract.Available() {
		log.Info("extraction worker disabled (VERTEX_PROJECT or R2 is not configured)")
		return
	}
	stop := a.StartWorker(context.Background())
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, syscall.SIGTERM, syscall.SIGINT)
	go func() {
		sig := <-ch
		log.Info("shutting down extraction worker", slog.String("signal", sig.String()))
		stop()
		signal.Reset(syscall.SIGTERM, syscall.SIGINT)
		if p, err := os.FindProcess(os.Getpid()); err == nil {
			_ = p.Signal(sig)
		}
	}()
}
