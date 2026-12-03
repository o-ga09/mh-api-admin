// Package app は設定から依存を組み立てる。
//
// 同じコアを 2 つの入口から使う:
//   - Next.js の route.go（app/api/admin/**/route.go）: Admin() が遅延初期化した Server を返す。
//     next start / standalone では全 route.go が 1 つの Go プロセスにまとまり、Admin() の初期化はプロセスごとに 1 回。
//   - cmd/server: New で組み立てて Handler() を http.Server に渡す。クラスタ内の単体サーバー。
//
// DB 接続は遅延して張られるので、起動時に DB が落ちていても生成は失敗しない。
package app

import (
	"log/slog"
	"net/http"
	"os"
	"sync"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/internal/httpapi"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

type App struct {
	Conns   *db.Conns
	Data    *service.Data
	Staging *staging.Service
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
	stg := &staging.Service{Conns: conns, Repo: repository.Staging{Table: admin + ".staging_item"}, Data: data}
	aud := &service.AuditList{Conns: conns, Repo: repository.Audit{Table: admin + ".audit_log"}}
	auth := &middleware.HMACAuth{
		Secret:        cfg.Auth.SharedSecret,
		AllowedEmails: cfg.Auth.AllowedEmails,
		AllowedSubs:   cfg.Auth.AllowedSubs,
		MaxSkew:       cfg.Auth.MaxSkew,
	}
	return &App{Conns: conns, Data: data, Staging: stg, Server: httpapi.NewServer(data, stg, aud, auth, log)}
}

// Handler は BasePath 付きでルーティングした http.Handler（cmd/server 用）。
func (a *App) Handler() http.Handler { return a.Server.Mux() }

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
	})
	return shared
}
