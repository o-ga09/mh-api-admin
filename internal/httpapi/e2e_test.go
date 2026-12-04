package httpapi_test

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/app"
	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

type client struct {
	t   *testing.T
	srv *httptest.Server
	sec string
	sub string
	em  string
}

func newClient(t *testing.T) (*client, *testdb.Env, *app.App) {
	t.Helper()
	return newClientWith(t, func(*config.Config) {})
}

// newClientWith は設定を書き換えてから組み立てる（R2 を有効にするときなど）。
func newClientWith(t *testing.T, mut func(*config.Config)) (*client, *testdb.Env, *app.App) {
	t.Helper()
	env := testdb.New(t)
	cfg := env.Config
	mut(&cfg)
	a := app.Build(env.Conns, cfg, slog.New(slog.NewTextHandler(io.Discard, nil)))
	srv := httptest.NewServer(testMux(a.Server))
	t.Cleanup(srv.Close)
	return &client{t: t, srv: srv, sec: env.Config.Auth.SharedSecret, sub: "sub-owner", em: "owner@example.com"}, env, a
}

func (c *client) do(method, target string, body any) (int, map[string]any) {
	c.t.Helper()
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.srv.URL+target, rd)
	now := time.Now()
	req.Header.Set(middleware.HeaderSub, c.sub)
	req.Header.Set(middleware.HeaderEmail, c.em)
	req.Header.Set(middleware.HeaderTimestamp, strconv.FormatInt(now.Unix(), 10))
	req.Header.Set(middleware.HeaderSignature, middleware.Sign(c.sec, now, c.sub, c.em, method, target))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var out map[string]any
	raw, _ := io.ReadAll(resp.Body)
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &out); err != nil {
			c.t.Fatalf("%s %s: non-JSON response %q", method, target, raw)
		}
	}
	return resp.StatusCode, out
}

func expect(t *testing.T, got, want int, body map[string]any) {
	t.Helper()
	if got != want {
		t.Fatalf("status = %d, want %d (body %v)", got, want, body)
	}
}

func idOf(m map[string]any) string { return strconv.FormatInt(int64(m["id"].(float64)), 10) }

func TestAdminFlow(t *testing.T) {
	c, _, _ := newClient(t)

	st, body := c.do("GET", "/api/admin/health", nil)
	expect(t, st, 200, body)
	if body["db"].(map[string]any)["status"] != "ok" {
		t.Fatalf("health: %v", body)
	}

	st, body = c.do("GET", "/api/admin/resources", nil)
	expect(t, st, 200, body)
	if n := len(body["resources"].([]any)); n != 15 {
		t.Fatalf("resources = %d", n)
	}

	// 作成 → 取得 → 更新 → 一覧 → 削除
	st, body = c.do("POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"monster_id": "m1", "name": "リオレウス", "name_en": "Rathalos"}})
	expect(t, st, 201, body)
	id := idOf(body)

	st, body = c.do("GET", "/api/admin/data/monster/"+id, nil)
	expect(t, st, 200, body)
	if body["values"].(map[string]any)["name_en"] != "Rathalos" {
		t.Fatalf("get: %v", body)
	}

	st, body = c.do("PUT", "/api/admin/data/monster/"+id, map[string]any{"values": map[string]any{"element": "火"}})
	expect(t, st, 200, body)

	st, body = c.do("GET", "/api/admin/data/monster?q=Rath&filter.element="+"%E7%81%AB&page=1&pageSize=5", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 || body["pageSize"].(float64) != 5 {
		t.Fatalf("list: %v", body)
	}

	st, body = c.do("DELETE", "/api/admin/data/monster/"+id, nil)
	expect(t, st, 204, body)
	st, body = c.do("GET", "/api/admin/data/monster/"+id, nil)
	expect(t, st, 404, body)
	st, body = c.do("GET", "/api/admin/data/monster?includeDeleted=true", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 {
		t.Fatalf("includeDeleted: %v", body)
	}

	// 監査ログ
	st, body = c.do("GET", "/api/admin/audit?table=monster&operation=update", nil)
	expect(t, st, 200, body)
	items := body["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["actor"] != "owner@example.com" || items[0].(map[string]any)["actorSub"] != "sub-owner" || items[0].(map[string]any)["primaryKey"] != id {
		t.Fatalf("audit: %v", body)
	}
	_, body = c.do("GET", "/api/admin/audit", nil)
	if body["total"].(float64) != 3 {
		t.Fatalf("audit total: %v", body)
	}
}

func TestErrorResponses(t *testing.T) {
	c, _, _ := newClient(t)
	cases := []struct {
		name, method, target string
		body                 any
		status               int
		code                 string
	}{
		{"unknown resource", "GET", "/api/admin/data/nope", nil, 404, "not_found"},
		{"non-numeric id", "GET", "/api/admin/data/monster/abc", nil, 400, "bad_request"},
		{"zero id", "GET", "/api/admin/data/monster/0", nil, 422, "validation_failed"},
		{"validation", "POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"name": "x"}}, 422, "validation_failed"},
		{"bad filter", "GET", "/api/admin/data/monster?filter.zzz=1", nil, 400, "bad_request"},
		{"negative page", "GET", "/api/admin/data/monster?page=-1", nil, 422, "validation_failed"},
		{"page not a number", "GET", "/api/admin/data/monster?page=x", nil, 400, "bad_request"},
		{"pageSize too large", "GET", "/api/admin/data/monster?pageSize=101", nil, 422, "validation_failed"},
		{"bad bool", "GET", "/api/admin/data/monster?includeDeleted=maybe", nil, 400, "bad_request"},
		{"bad audit op", "GET", "/api/admin/audit?operation=drop", nil, 422, "validation_failed"},
		{"bad audit time", "GET", "/api/admin/audit?from=yesterday", nil, 400, "bad_request"},
		{"bad staging status", "GET", "/api/admin/staging?status=x", nil, 422, "validation_failed"},
		{"reject reason too long", "POST", "/api/admin/staging/1/reject", map[string]any{"reason": strings.Repeat("あ", 501)}, 422, "validation_failed"},
		{"values missing", "POST", "/api/admin/data/monster", map[string]any{}, 422, "validation_failed"},
		{"missing staging", "POST", "/api/admin/staging/999/approve", nil, 404, "not_found"},
		{"no body", "POST", "/api/admin/data/monster", nil, 422, "validation_failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, body := c.do(tc.method, tc.target, tc.body)
			expect(t, st, tc.status, body)
			if got := body["error"].(map[string]any)["code"]; got != tc.code {
				t.Fatalf("code = %v, want %s", got, tc.code)
			}
		})
	}
	st, body := c.do("POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"name": "x"}})
	expect(t, st, 422, body)
	fields := body["error"].(map[string]any)["fields"].([]any)
	if fields[0].(map[string]any)["field"] != "monster_id" {
		t.Fatalf("fields: %v", fields)
	}
}

func TestAuthRequiredOnEveryAdminRoute(t *testing.T) {
	c, _, _ := newClient(t)
	routes := []struct{ method, path string }{
		{"GET", "/api/admin/health"}, {"GET", "/api/admin/resources"},
		{"GET", "/api/admin/data/monster"}, {"POST", "/api/admin/data/monster"},
		{"GET", "/api/admin/data/monster/1"}, {"PUT", "/api/admin/data/monster/1"}, {"DELETE", "/api/admin/data/monster/1"},
		{"GET", "/api/admin/staging"}, {"POST", "/api/admin/staging"}, {"GET", "/api/admin/staging/1"},
		{"POST", "/api/admin/media/upload-url"}, {"GET", "/api/admin/media/1/url"},
		{"POST", "/api/admin/staging/1/approve"}, {"POST", "/api/admin/staging/1/reject"},
		{"GET", "/api/admin/audit"},
	}
	for _, r := range routes {
		req, _ := http.NewRequest(r.method, c.srv.URL+r.path, strings.NewReader("{}"))
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != 401 {
			t.Errorf("%s %s without credentials = %d, want 401", r.method, r.path, resp.StatusCode)
		}
	}
	// 許可リスト外（署名は正しい）は 403 で、書き込みは行われない
	c.sub, c.em = "sub-stranger", "stranger@example.com"
	st, body := c.do("POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"monster_id": "m1", "name": "x"}})
	expect(t, st, 403, body)
	c.sub, c.em = "sub-owner", "owner@example.com"
	st, body = c.do("GET", "/api/admin/data/monster", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 0 {
		t.Fatal("forbidden request must not write")
	}
}

func TestStagingFlow(t *testing.T) {
	c, _, a := newClient(t)
	ctxItem := &model.StagingItem{JobID: "job-9", Resource: "item", Extracted: `{"item_id":"i1","name":"火竜の鱗"}`}
	rejectItem := &model.StagingItem{JobID: "job-9", Resource: "item", Extracted: `{"item_id":"i2","name":"誤り"}`}
	for _, it := range []*model.StagingItem{ctxItem, rejectItem} {
		if err := a.Staging.Submit(ctxWith(), it); err != nil {
			t.Fatal(err)
		}
	}

	st, body := c.do("GET", "/api/admin/staging?status=pending&jobId=job-9", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 2 {
		t.Fatalf("list: %v", body)
	}
	id := strconv.FormatUint(ctxItem.ID, 10)
	st, body = c.do("GET", "/api/admin/staging/"+id, nil)
	expect(t, st, 200, body)
	if body["payload"].(map[string]any)["name"] != "火竜の鱗" || body["status"] != "pending" {
		t.Fatalf("get: %v", body)
	}

	st, body = c.do("POST", "/api/admin/staging/"+id+"/approve", nil)
	expect(t, st, 200, body)
	if body["status"] != "registered" || body["reviewedBy"] != "owner@example.com" || body["appliedId"] == nil {
		t.Fatalf("approve: %v", body)
	}
	st, body = c.do("POST", "/api/admin/staging/"+id+"/approve", nil)
	expect(t, st, 409, body)

	rid := strconv.FormatUint(rejectItem.ID, 10)
	st, body = c.do("POST", "/api/admin/staging/"+rid+"/reject", map[string]any{"reason": "誤認識"})
	expect(t, st, 200, body)
	if body["status"] != "rejected" || body["rejectReason"] != "誤認識" {
		t.Fatalf("reject: %v", body)
	}

	st, body = c.do("GET", "/api/admin/data/item", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 {
		t.Fatalf("only the approved item must be in production: %v", body)
	}
	_, body = c.do("GET", "/api/admin/audit?table=item", nil)
	if body["total"].(float64) != 1 || body["items"].([]any)[0].(map[string]any)["stagingId"] == nil {
		t.Fatalf("audit for approval: %v", body)
	}
}
