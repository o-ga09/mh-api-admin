// Package httpapi は REST の入口。net/http の http.Handler だけを公開するので、
// 単体サーバー（cmd/server）にも、Vercel の関数のような別のホスト形態にも同じハンドラを渡せる。
package httpapi

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/o-ga09/mh-api-admin/api/internal/audit"
	"github.com/o-ga09/mh-api-admin/api/internal/service"
	"github.com/o-ga09/mh-api-admin/api/internal/staging"
)

const maxBody = 1 << 20

type Server struct {
	Data    *service.Data
	Staging *staging.Service
	Audit   *service.AuditList
	Auth    Authenticator
	log     *slog.Logger
}

// New はルーティング済みの http.Handler を返す。
func New(data *service.Data, stg *staging.Service, aud *service.AuditList, auth Authenticator, log *slog.Logger) http.Handler {
	if log == nil {
		log = slog.Default()
	}
	s := &Server{Data: data, Staging: stg, Audit: aud, Auth: auth, log: log}
	mux := http.NewServeMux()

	// 認証なし。プロセスの生存だけ（DB は見ない）。クラスタの liveness 用。
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	admin := func(pattern string, h http.HandlerFunc) {
		mux.Handle(pattern, s.authenticated(h))
	}
	admin("GET /v1/admin/health", s.health)
	admin("GET /v1/admin/resources", s.resources)
	admin("GET /v1/admin/data/{resource}", s.listData)
	admin("POST /v1/admin/data/{resource}", s.createData)
	admin("GET /v1/admin/data/{resource}/{id}", s.getData)
	admin("PUT /v1/admin/data/{resource}/{id}", s.updateData)
	admin("DELETE /v1/admin/data/{resource}/{id}", s.deleteData)
	admin("GET /v1/admin/staging", s.listStaging)
	admin("GET /v1/admin/staging/{id}", s.getStaging)
	admin("POST /v1/admin/staging/{id}/approve", s.approveStaging)
	admin("POST /v1/admin/staging/{id}/reject", s.rejectStaging)
	admin("GET /v1/admin/audit", s.listAudit)

	return s.recoverer(s.logging(mux))
}

func (s *Server) authenticated(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		actor, err := s.Auth.Authenticate(r)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		next(w, r.WithContext(audit.WithActor(r.Context(), actor)))
	})
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(code int) {
	w.status = code
	w.ResponseWriter.WriteHeader(code)
}

func (s *Server) logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)
		// クエリ・ヘッダー・本文は記録しない（認証情報を含みうるため）
		s.log.Info("request", slog.String("method", r.Method), slog.String("path", r.URL.Path),
			slog.Int("status", sw.status), slog.Duration("took", time.Since(start)))
	})
}

func (s *Server) recoverer(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				s.log.Error("panic", slog.Any("panic", v))
				writeError(w, http.StatusInternalServerError, "internal", "internal error", nil)
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// decodeBody は JSON の本文を読む。数値は json.Number で受け、整数の判定を正確にする。
func decodeBody(w http.ResponseWriter, r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	dec.UseNumber()
	if err := dec.Decode(v); err != nil {
		if err == io.EOF {
			return &service.BadRequestError{Message: "request body is required"}
		}
		return &service.BadRequestError{Message: "invalid JSON body"}
	}
	return nil
}

func pathID(r *http.Request) (uint64, error) {
	id, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil || id == 0 {
		return 0, service.ErrNotFound
	}
	return id, nil
}
