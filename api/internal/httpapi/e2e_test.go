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

	"github.com/o-ga09/mh-api-admin/api/internal/app"
	"github.com/o-ga09/mh-api-admin/api/internal/httpapi"
	"github.com/o-ga09/mh-api-admin/api/internal/model"
	"github.com/o-ga09/mh-api-admin/api/internal/testdb"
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
	env := testdb.New(t)
	a := app.Build(env.Conns, env.Config, slog.New(slog.NewTextHandler(io.Discard, nil)))
	srv := httptest.NewServer(a.Handler())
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
	req.Header.Set(httpapi.HeaderSub, c.sub)
	req.Header.Set(httpapi.HeaderEmail, c.em)
	req.Header.Set(httpapi.HeaderTimestamp, strconv.FormatInt(now.Unix(), 10))
	req.Header.Set(httpapi.HeaderSignature, httpapi.Sign(c.sec, now, c.sub, c.em, method, target))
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

	st, body := c.do("GET", "/v1/admin/health", nil)
	expect(t, st, 200, body)
	if body["db"].(map[string]any)["status"] != "ok" {
		t.Fatalf("health: %v", body)
	}

	st, body = c.do("GET", "/v1/admin/resources", nil)
	expect(t, st, 200, body)
	if n := len(body["resources"].([]any)); n != 15 {
		t.Fatalf("resources = %d", n)
	}

	// 作成 → 取得 → 更新 → 一覧 → 削除
	st, body = c.do("POST", "/v1/admin/data/monster", map[string]any{"values": map[string]any{"monster_id": "m1", "name": "リオレウス", "name_en": "Rathalos"}})
	expect(t, st, 201, body)
	id := idOf(body)

	st, body = c.do("GET", "/v1/admin/data/monster/"+id, nil)
	expect(t, st, 200, body)
	if body["values"].(map[string]any)["name_en"] != "Rathalos" {
		t.Fatalf("get: %v", body)
	}

	st, body = c.do("PUT", "/v1/admin/data/monster/"+id, map[string]any{"values": map[string]any{"element": "火"}})
	expect(t, st, 200, body)

	st, body = c.do("GET", "/v1/admin/data/monster?q=Rath&filter.element="+"%E7%81%AB&page=1&pageSize=5", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 || body["pageSize"].(float64) != 5 {
		t.Fatalf("list: %v", body)
	}

	st, body = c.do("DELETE", "/v1/admin/data/monster/"+id, nil)
	expect(t, st, 204, body)
	st, body = c.do("GET", "/v1/admin/data/monster/"+id, nil)
	expect(t, st, 404, body)
	st, body = c.do("GET", "/v1/admin/data/monster?includeDeleted=true", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 {
		t.Fatalf("includeDeleted: %v", body)
	}

	// 監査ログ
	st, body = c.do("GET", "/v1/admin/audit?table=monster&operation=update", nil)
	expect(t, st, 200, body)
	items := body["items"].([]any)
	if len(items) != 1 || items[0].(map[string]any)["actor"] != "owner@example.com" || items[0].(map[string]any)["primaryKey"] != id {
		t.Fatalf("audit: %v", body)
	}
	_, body = c.do("GET", "/v1/admin/audit", nil)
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
		{"unknown resource", "GET", "/v1/admin/data/nope", nil, 404, "not_found"},
		{"bad id", "GET", "/v1/admin/data/monster/abc", nil, 404, "not_found"},
		{"validation", "POST", "/v1/admin/data/monster", map[string]any{"values": map[string]any{"name": "x"}}, 422, "validation_failed"},
		{"bad filter", "GET", "/v1/admin/data/monster?filter.zzz=1", nil, 400, "bad_request"},
		{"bad page", "GET", "/v1/admin/data/monster?page=-1", nil, 400, "bad_request"},
		{"bad bool", "GET", "/v1/admin/data/monster?includeDeleted=maybe", nil, 400, "bad_request"},
		{"bad audit op", "GET", "/v1/admin/audit?operation=drop", nil, 400, "bad_request"},
		{"bad audit time", "GET", "/v1/admin/audit?from=yesterday", nil, 400, "bad_request"},
		{"bad staging status", "GET", "/v1/admin/staging?status=x", nil, 400, "bad_request"},
		{"missing staging", "POST", "/v1/admin/staging/999/approve", nil, 404, "not_found"},
		{"no body", "POST", "/v1/admin/data/monster", nil, 400, "bad_request"},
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
	st, body := c.do("POST", "/v1/admin/data/monster", map[string]any{"values": map[string]any{"name": "x"}})
	expect(t, st, 422, body)
	fields := body["error"].(map[string]any)["fields"].([]any)
	if fields[0].(map[string]any)["field"] != "monster_id" {
		t.Fatalf("fields: %v", fields)
	}
}

func TestAuthRequiredOnEveryAdminRoute(t *testing.T) {
	c, _, _ := newClient(t)
	routes := []struct{ method, path string }{
		{"GET", "/v1/admin/health"}, {"GET", "/v1/admin/resources"},
		{"GET", "/v1/admin/data/monster"}, {"POST", "/v1/admin/data/monster"},
		{"GET", "/v1/admin/data/monster/1"}, {"PUT", "/v1/admin/data/monster/1"}, {"DELETE", "/v1/admin/data/monster/1"},
		{"GET", "/v1/admin/staging"}, {"GET", "/v1/admin/staging/1"},
		{"POST", "/v1/admin/staging/1/approve"}, {"POST", "/v1/admin/staging/1/reject"},
		{"GET", "/v1/admin/audit"},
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
	st, body := c.do("POST", "/v1/admin/data/monster", map[string]any{"values": map[string]any{"monster_id": "m1", "name": "x"}})
	expect(t, st, 403, body)
	c.sub, c.em = "sub-owner", "owner@example.com"
	st, body = c.do("GET", "/v1/admin/data/monster", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 0 {
		t.Fatal("forbidden request must not write")
	}
	// liveness は認証なし
	resp, err := http.Get(c.srv.URL + "/healthz")
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("healthz: %v %v", resp, err)
	}
	_ = resp.Body.Close()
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

	st, body := c.do("GET", "/v1/admin/staging?status=pending&jobId=job-9", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 2 {
		t.Fatalf("list: %v", body)
	}
	id := strconv.FormatUint(ctxItem.ID, 10)
	st, body = c.do("GET", "/v1/admin/staging/"+id, nil)
	expect(t, st, 200, body)
	if body["payload"].(map[string]any)["name"] != "火竜の鱗" || body["status"] != "pending" {
		t.Fatalf("get: %v", body)
	}

	st, body = c.do("POST", "/v1/admin/staging/"+id+"/approve", nil)
	expect(t, st, 200, body)
	if body["status"] != "registered" || body["reviewedBy"] != "owner@example.com" || body["appliedId"] == nil {
		t.Fatalf("approve: %v", body)
	}
	st, body = c.do("POST", "/v1/admin/staging/"+id+"/approve", nil)
	expect(t, st, 409, body)

	rid := strconv.FormatUint(rejectItem.ID, 10)
	st, body = c.do("POST", "/v1/admin/staging/"+rid+"/reject", map[string]any{"reason": "誤認識"})
	expect(t, st, 200, body)
	if body["status"] != "rejected" || body["rejectReason"] != "誤認識" {
		t.Fatalf("reject: %v", body)
	}

	st, body = c.do("GET", "/v1/admin/data/item", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 {
		t.Fatalf("only the approved item must be in production: %v", body)
	}
	_, body = c.do("GET", "/v1/admin/audit?table=item", nil)
	if body["total"].(float64) != 1 || body["items"].([]any)[0].(map[string]any)["stagingId"] == nil {
		t.Fatalf("audit for approval: %v", body)
	}
}
