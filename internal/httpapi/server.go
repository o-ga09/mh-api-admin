// Package httpapi は管理画面 API のハンドラの実体。
//
// ルーティングは Echo v5 のルーターで行う（Server.Handler）。Next.js 側は app/api/admin/[...path]/route.go の 1 つのキャッチオールだけで、
// Vercel の Function 数（Hobby は 12 まで）を増やさない。共通のミドルウェア（Echo v5 の MiddlewareFunc）は Handler が全ルートに適用する。
package httpapi

import (
	"log/slog"
	"net/http"
	"strings"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/handler"
	"github.com/o-ga09/mh-api-admin/internal/health"
	"github.com/o-ga09/mh-api-admin/internal/media"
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
	Media   *media.Service
	Checks  *health.Service // GET /health。app.Build が設定する
	adapter *handler.Adapter
	initErr error // 設定の読み込みに失敗したとき。全リクエストを 500 にする
}

// NewServer はハンドラの集合を作る。共通のミドルウェアスタックは middleware.Standard。
func NewServer(data *service.Data, stg *staging.Service, aud *service.AuditList, med *media.Service, auth middleware.Authenticator, log *slog.Logger) *Server {
	if log == nil {
		log = slog.Default()
	}
	return &Server{Data: data, Staging: stg, Audit: aud, Media: med, adapter: handler.New(log, middleware.Standard(log, auth)...)}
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

// Handler は全エンドポイントを Echo v5 のルーターで振り分ける http.Handler（共通のミドルウェア適用済み）。
// app/api/admin/[...path]/route.go の 1 つのキャッチオールがこれを呼ぶ。
// 動的セグメントは Echo のパスパラメータ（c.Param）として読める。
func (s *Server) Handler() http.Handler {
	if s.initErr != nil {
		return s.adapter.Fail(s.initErr)
	}
	var routes []handler.Route
	for _, rt := range s.Routes() {
		routes = append(routes, handler.Route{Method: rt.Method, Path: BasePath + echoPath(rt.Path), Handler: rt.Handler})
	}
	return s.adapter.Router(routes)
}

// echoPath は net/http のパターン（/data/{type}）を Echo のパターン（/data/:type）にする。
func echoPath(p string) string {
	return strings.NewReplacer("{", ":", "}", "").Replace(p)
}

// Route は 1 つのエンドポイント。Path は BasePath からの相対（net/http のパターン形式）。
type Route struct {
	Method  string
	Path    string
	Handler echo.HandlerFunc
	Params  []string // Path の動的セグメント名（出現順）
}

// Routes は全エンドポイントの表。Handler（Echo v5 のルーター）への登録と、route.go の検査（テスト）に使う。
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
		{"POST", "/staging", s.CreateStaging, nil},
		{"GET", "/staging/{id}", s.GetStaging, []string{"id"}},
		{"POST", "/staging/{id}/approve", s.ApproveStaging, []string{"id"}},
		{"POST", "/staging/{id}/reject", s.RejectStaging, []string{"id"}},
		{"POST", "/media/upload-url", s.IssueUploadURL, nil},
		{"GET", "/media/{id}/url", s.IssueViewURL, []string{"id"}},
		{"GET", "/audit", s.ListAudit, nil},
	}
}
