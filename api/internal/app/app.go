// Package app は設定から依存を組み立て、http.Handler を返す。
//
// ここが「Go のコア」と「HTTP の入口」の境界。同じ App.Handler を、
//   - cmd/server（クラスタ内に置ける単体の HTTP サーバー）と、
//   - 将来の Vercel の Go 関数（薄いラッパーが Handler.ServeHTTP を呼ぶだけ）
//
// のどちらからも使える。DB 接続は遅延して張られ、起動時に DB が落ちていても生成は失敗しない。
package app

import (
	"log/slog"
	"net/http"

	"github.com/o-ga09/mh-api-admin/api/internal/audit"
	"github.com/o-ga09/mh-api-admin/api/internal/config"
	"github.com/o-ga09/mh-api-admin/api/internal/db"
	"github.com/o-ga09/mh-api-admin/api/internal/httpapi"
	"github.com/o-ga09/mh-api-admin/api/internal/repository"
	"github.com/o-ga09/mh-api-admin/api/internal/service"
	"github.com/o-ga09/mh-api-admin/api/internal/staging"
)

type App struct {
	Conns   *db.Conns
	Data    *service.Data
	Staging *staging.Service
	handler http.Handler
}

// New は依存を組み立てる。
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
	auth := &httpapi.HMACAuth{
		Secret:        cfg.Auth.SharedSecret,
		AllowedEmails: cfg.Auth.AllowedEmails,
		AllowedSubs:   cfg.Auth.AllowedSubs,
		MaxSkew:       cfg.Auth.MaxSkew,
	}
	return &App{Conns: conns, Data: data, Staging: stg, handler: httpapi.New(data, stg, aud, auth, log)}
}

// Handler は HTTP の入口。
func (a *App) Handler() http.Handler { return a.handler }

func (a *App) Close() error { return a.Conns.Close() }
