// Package httpapi は管理画面 API のハンドラの実体。
//
// ルーティングは Next.js のファイルルーティング（app/api/admin/**/route.go）に任せる。
// route.go は Server.Handle で、ハンドラに共通のミドルウェア（Echo v5 の MiddlewareFunc）を適用して公開するだけの薄い橋渡し。
// 単体サーバー（cmd/server）も同じ Server を標準の http.ServeMux に載せるだけで、ハンドラは共有する。
package httpapi

import (
	"log/slog"
	"net/http"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/handler"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

// BasePath は全エンドポイントの接頭辞。Next.js の app/api/admin に対応する。
const BasePath = "/api/admin"

type Server struct {
	Data    *service.Data
	Staging *staging.Service
	Audit   *service.AuditList
	adapter *handler.Adapter
	initErr error // 設定の読み込みに失敗したとき。全リクエストを 500 にする
}

// NewServer はハンドラの集合を作る。共通のミドルウェアスタックは middleware.Standard。
func NewServer(data *service.Data, stg *staging.Service, aud *service.AuditList, auth middleware.Authenticator, log *slog.Logger) *Server {
	if log == nil {
		log = slog.Default()
	}
	return &Server{Data: data, Staging: stg, Audit: aud, adapter: handler.New(log, middleware.Standard(log, auth)...)}
}

// Unavailable は初期化に失敗したときの Server。すべてのリクエストに 500 を返す（詳細はログにだけ出す）。
func Unavailable(err error, log *slog.Logger) *Server {
	if log == nil {
		log = slog.Default()
	}
	log.Error("admin api unavailable", slog.Any("err", err))
	return &Server{adapter: handler.New(log), initErr: err}
}

// Handle は route.go から使う。ハンドラを共通のミドルウェアで包み、http.HandlerFunc にする。
// params は動的セグメントの名前（URL の [type] / [id] に対応。例: Handle(s.GetData, "type", "id")）。
func (s *Server) Handle(fn echo.HandlerFunc, params ...string) http.HandlerFunc {
	if s.initErr != nil {
		return s.adapter.Fail(s.initErr)
	}
	return s.adapter.Handle(fn, params...)
}

// Route は 1 つのエンドポイント。Path は BasePath からの相対（net/http のパターン形式）。
type Route struct {
	Method  string
	Path    string
	Handler echo.HandlerFunc
	Params  []string // Path の動的セグメント名（出現順）
}

// Routes は全エンドポイントの表。cmd/server のルーティングと、route.go の配置の検査（テスト）に使う。
func (s *Server) Routes() []Route {
	return []Route{
		{"GET", "/health", s.Health, nil},
		{"GET", "/resources", s.Resources, nil},
		{"GET", "/data/{type}", s.ListData, []string{"type"}},
		{"POST", "/data/{type}", s.CreateData, []string{"type"}},
		{"GET", "/data/{type}/{id}", s.GetData, []string{"type", "id"}},
		{"PUT", "/data/{type}/{id}", s.UpdateData, []string{"type", "id"}},
		{"DELETE", "/data/{type}/{id}", s.DeleteData, []string{"type", "id"}},
		{"GET", "/staging", s.ListStaging, nil},
		{"GET", "/staging/{id}", s.GetStaging, []string{"id"}},
		{"POST", "/staging/{id}/approve", s.ApproveStaging, []string{"id"}},
		{"POST", "/staging/{id}/reject", s.RejectStaging, []string{"id"}},
		{"GET", "/audit", s.ListAudit, nil},
	}
}

// Mux は cmd/server 用に、標準の http.ServeMux へ全エンドポイントを載せる（BasePath 付き。ファイルルーティングと同じ URL）。
// /healthz は認証なしでプロセスの生存だけを返す（クラスタの liveness 用。route.go 構成では Next.js のサーバーが担う）。
func (s *Server) Mux() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok"}` + "\n"))
	})
	for _, rt := range s.Routes() {
		mux.HandleFunc(rt.Method+" "+BasePath+rt.Path, s.Handle(rt.Handler, rt.Params...))
	}
	return mux
}
