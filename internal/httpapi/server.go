// Package httpapi は管理画面 API のハンドラの実体。
//
// URL のルーティングは Next.js のファイルルーティングで行う（app/api/admin/**/route.go。1 エンドポイント = 1 ディレクトリ。動的セグメントは [type] / [id]）。
// 各 route.go は Server.Handle で共通のミドルウェア（Echo v5 の MiddlewareFunc）を適用するだけで、エンドポイントの一覧は Server.Routes() に 1 か所にまとめている。
package httpapi

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/extract"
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
	Checks  *health.Service  // GET /health。app.Build が設定する
	Extract *extract.Service // 抽出ジョブ。app.Build が設定する
	// EventInterval は抽出ジョブの SSE がジョブ行を読み直す間隔。0 なら既定値（テストで短くする）。
	EventInterval time.Duration
	adapter       *handler.Adapter
	initErr       error // 設定の読み込みに失敗したとき。全リクエストを 500 にする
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

// Handler は Routes() の全エンドポイントを標準の ServeMux に載せた http.Handler。
// 本番は Next.js のファイルルーティングが各 route.go を呼ぶので使わない。route.go を介さずに（Next.js なしで）全エンドポイントを通すテスト用。
// 動的セグメントは route.go と同じく r.PathValue 経由で渡る。
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	for _, rt := range s.Routes() {
		mux.Handle(rt.Method+" "+BasePath+rt.Path, s.Handle(rt.Handler, rt.Params...))
	}
	return mux
}

// Route は 1 つのエンドポイント。Path は BasePath からの相対（net/http のパターン形式）。
type Route struct {
	Method  string
	Path    string
	Handler echo.HandlerFunc
	Params  []string // Path の動的セグメント名（出現順）
}

// Routes は全エンドポイントの表。app/api/admin/**/route.go の配置・メソッド・動的セグメント名と一致しなければならない（routes_test.go が検査する）。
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
		{"POST", "/staging/approve-batch", s.ApproveBatch, nil},
		{"POST", "/staging/{id}/approve", s.ApproveStaging, []string{"id"}},
		{"POST", "/staging/{id}/reject", s.RejectStaging, []string{"id"}},
		{"PUT", "/staging/{id}/corrected", s.SaveCorrected, []string{"id"}},
		{"POST", "/import/csv", s.ImportCSV, nil},
		{"GET", "/media", s.ListMedia, nil},
		{"POST", "/media/upload-url", s.IssueUploadURL, nil},
		{"GET", "/media/{id}/url", s.IssueViewURL, []string{"id"}},
		{"POST", "/extraction/classify", s.ClassifyExtractionMedia, nil},
		{"GET", "/extraction/jobs", s.ListExtractionJobs, nil},
		{"POST", "/extraction/jobs", s.CreateExtractionJob, nil},
		{"GET", "/extraction/jobs/{id}", s.GetExtractionJob, []string{"id"}},
		{"GET", "/extraction/jobs/{id}/events", s.StreamExtractionJob, []string{"id"}},
		{"POST", "/extraction/jobs/{id}/retry", s.RetryExtractionJob, []string{"id"}},
		{"POST", "/extraction/jobs/{id}/cancel", s.CancelExtractionJob, []string{"id"}},
		{"GET", "/audit", s.ListAudit, nil},
	}
}
