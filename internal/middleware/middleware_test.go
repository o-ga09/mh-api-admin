package middleware_test

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/handler"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

const secret = "test-secret-test-secret-test-secret-00"

func stack() []echo.MiddlewareFunc {
	return middleware.Standard(quiet, &middleware.HMACAuth{
		Secret: secret, AllowedEmails: []string{"owner@example.com"}, MaxSkew: time.Minute,
	})
}

func signedGET(target string) *http.Request {
	r := httptest.NewRequest("GET", target, nil)
	now := time.Now()
	r.Header.Set(middleware.HeaderSub, "sub-1")
	r.Header.Set(middleware.HeaderEmail, "owner@example.com")
	r.Header.Set(middleware.HeaderTimestamp, itoa(now.Unix()))
	r.Header.Set(middleware.HeaderSignature, middleware.Sign(secret, now, "sub-1", "owner@example.com", "GET", target))
	return r
}

func itoa(n int64) string {
	const digits = "0123456789"
	if n == 0 {
		return "0"
	}
	var b []byte
	for n > 0 {
		b = append([]byte{digits[n%10]}, b...)
		n /= 10
	}
	return string(b)
}

func TestStackAuthenticatesAndSetsActorAndRequestID(t *testing.T) {
	var gotActor audit.Actor
	h := handler.New(quiet, stack()...).Handle(func(c *echo.Context) error {
		gotActor, _ = audit.ActorFrom(c.Request().Context())
		return c.String(200, "ok")
	})
	rec := httptest.NewRecorder()
	h(rec, signedGET("/x"))
	if rec.Code != 200 || gotActor.Sub != "sub-1" || gotActor.Email != "owner@example.com" {
		t.Fatalf("status=%d actor=%+v", rec.Code, gotActor)
	}
	if rec.Header().Get("X-Request-Id") == "" {
		t.Error("X-Request-Id must be set")
	}
}

func TestStackRejectsUnauthenticatedBeforeHandler(t *testing.T) {
	called := false
	h := handler.New(quiet, stack()...).Handle(func(c *echo.Context) error { called = true; return nil })
	rec := httptest.NewRecorder()
	h(rec, httptest.NewRequest("GET", "/x", nil))
	if called || rec.Code != 401 || !strings.Contains(rec.Body.String(), `"code":"unauthorized"`) || !strings.Contains(rec.Body.String(), `"requestId"`) {
		t.Fatalf("called=%v status=%d body=%s", called, rec.Code, rec.Body)
	}
}

func TestStackRecoversPanicsWithoutLeaking(t *testing.T) {
	h := handler.New(quiet, stack()...).Handle(func(c *echo.Context) error { panic("secret detail") })
	rec := httptest.NewRecorder()
	h(rec, signedGET("/x"))
	if rec.Code != 500 || strings.Contains(rec.Body.String(), "secret detail") || !strings.Contains(rec.Body.String(), `"code":"internal"`) {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body)
	}
}

func TestStackLimitsBodySize(t *testing.T) {
	h := handler.New(quiet, stack()...).Handle(func(c *echo.Context) error {
		var v struct {
			A string `json:"a"`
		}
		return c.Bind(&v)
	})
	req := httptest.NewRequest("POST", "/x", strings.NewReader(`{"a":"`+strings.Repeat("x", 2<<20)+`"}`))
	req.Header.Set("Content-Type", "application/json")
	now := time.Now()
	req.Header.Set(middleware.HeaderSub, "sub-1")
	req.Header.Set(middleware.HeaderEmail, "owner@example.com")
	req.Header.Set(middleware.HeaderTimestamp, itoa(now.Unix()))
	req.Header.Set(middleware.HeaderSignature, middleware.Sign(secret, now, "sub-1", "owner@example.com", "POST", "/x"))
	rec := httptest.NewRecorder()
	h(rec, req)
	if rec.Code != 413 {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body)
	}
}
