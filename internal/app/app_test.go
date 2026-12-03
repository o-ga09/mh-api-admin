package app_test

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/app"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

// 設定から組み立てる経路（cmd/server が通る道）で、署名つきのリクエストが DB まで届くこと。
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
	a.Handler().ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}
}
