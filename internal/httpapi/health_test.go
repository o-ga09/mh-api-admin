package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/health"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

type fakeDB struct{}

func (fakeDB) Health(context.Context) service.HealthResult {
	return service.HealthResult{Status: "ok", ResponseMs: 4, CheckedAt: time.Unix(0, 0).UTC()}
}

// GET /health が 4 項目（API・DB・R2・実行基盤）の状態を返すこと。R2 未設定・クラスタ外は偽の値ではなく状態で示す。
func TestServer_Health_ReportsEveryItem(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) }))
	t.Cleanup(api.Close)

	const secret = "0123456789abcdef0123456789abcdef"
	auth := &middleware.HMACAuth{Secret: secret, AllowedEmails: []string{"a@example.com"}, MaxSkew: time.Minute}
	s := NewServer(nil, nil, nil, nil, auth, slog.New(slog.NewTextHandler(io.Discard, nil)))
	s.Checks = &health.Service{
		DB: fakeDB{}, API: &health.APIProbe{URL: api.URL, Client: api.Client()}, Namespace: "mh-api",
		Opts: health.Options{TTL: time.Minute, Timeout: time.Second},
	}

	const target = "/api/admin/health"
	now := time.Now()
	req := httptest.NewRequest(http.MethodGet, target, nil)
	req.Header.Set(middleware.HeaderSub, "sub-a")
	req.Header.Set(middleware.HeaderEmail, "a@example.com")
	req.Header.Set(middleware.HeaderTimestamp, strconv.FormatInt(now.Unix(), 10))
	req.Header.Set(middleware.HeaderSignature, middleware.Sign(secret, now, "sub-a", "a@example.com", http.MethodGet, target))
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status = %d body = %s", rec.Code, rec.Body)
	}

	var got map[string]struct {
		Status     string `json:"status"`
		ResponseMs *int64 `json:"responseMs"`
		CheckedAt  string `json:"checkedAt"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"api": "ok", "db": "ok", "r2": "unconfigured", "k8s": "unavailable"}
	for k, st := range want {
		if got[k].Status != st || got[k].CheckedAt == "" {
			t.Errorf("%s = %+v, want status %s", k, got[k], st)
		}
	}
	if got["api"].ResponseMs == nil || got["r2"].ResponseMs != nil {
		t.Errorf("応答時間は計測できた項目だけに付く: %+v", got)
	}
	if !strings.Contains(rec.Body.String(), `"deployments":[]`) {
		t.Errorf("クラスタ外の deployments は空配列: %s", rec.Body)
	}
}
