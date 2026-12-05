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

func (c *client) doSignedAt(method, target string, body any, ts time.Time, mutate func(*http.Request)) (int, map[string]any) {
	c.t.Helper()
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.srv.URL+target, rd)
	req.Header.Set(middleware.HeaderSub, c.sub)
	req.Header.Set(middleware.HeaderEmail, c.em)
	req.Header.Set(middleware.HeaderTimestamp, strconv.FormatInt(ts.Unix(), 10))
	req.Header.Set(middleware.HeaderSignature, middleware.Sign(c.sec, ts, c.sub, c.em, method, target))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if mutate != nil {
		mutate(req)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer func() { _ = resp.Body.Close() }()
	var out map[string]any
	raw, _ := io.ReadAll(resp.Body)
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	return resp.StatusCode, out
}

func TestAuthSignatureAndExpiry(t *testing.T) {
	c, _, _ := newClient(t)
	now := time.Now()
	payload := map[string]any{"values": map[string]any{"monster_id": "m-auth", "name": "不正"}}

	cases := []struct {
		name   string
		ts     time.Time
		mutate func(*http.Request)
	}{
		{
			name: "署名シークレット不一致",
			ts:   now,
			mutate: func(r *http.Request) {
				r.Header.Set(middleware.HeaderSignature, middleware.Sign("wrong-secret-wrong-secret-wrong-00", now, c.sub, c.em, "POST", "/api/admin/data/monster"))
			},
		},
		{
			name:   "署名文字列改ざん",
			ts:     now,
			mutate: func(r *http.Request) { r.Header.Set(middleware.HeaderSignature, strings.Repeat("0", 64)) },
		},
		{
			name:   "Emailヘッダー改ざん",
			ts:     now,
			mutate: func(r *http.Request) { r.Header.Set(middleware.HeaderEmail, "tampered@example.com") },
		},
		{
			name:   "署名期限切れ（過去）",
			ts:     now.Add(-6 * time.Minute),
			mutate: nil,
		},
		{
			name:   "署名期限超過（未来）",
			ts:     now.Add(6 * time.Minute),
			mutate: nil,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, body := c.doSignedAt("POST", "/api/admin/data/monster", payload, tc.ts, tc.mutate)
			expect(t, st, 401, body)
			errObj, _ := body["error"].(map[string]any)
			if errObj["code"] != "unauthorized" {
				t.Fatalf("error code = %v, want unauthorized", errObj["code"])
			}
		})
	}

	st, body := c.do("GET", "/api/admin/data/monster", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 0 {
		t.Fatalf("unauthorized requests must not write: %v", body)
	}
}

func TestStagingCreateUpdateAndValidation(t *testing.T) {
	c, _, _ := newClient(t)

	// 本番レコードを作成
	st, created := c.do("POST", "/api/admin/data/monster", map[string]any{
		"values": map[string]any{"monster_id": "m-upd", "name": "リオレイア", "element": "火"},
	})
	expect(t, st, 201, created)
	targetID := uint64(created["id"].(float64))

	// update のステージング作成 → 承認 → 本番更新・監査ログ連携
	st, stg := c.do("POST", "/api/admin/staging", map[string]any{
		"jobId":     "job-upd-1",
		"resource":  "monster",
		"operation": "update",
		"targetId":  targetID,
		"extracted": map[string]any{"name_en": "Rathian"},
	})
	expect(t, st, 201, stg)
	if stg["operation"] != "update" || uint64(stg["targetId"].(float64)) != targetID || stg["validationErrors"] != nil {
		t.Fatalf("created update staging: %v", stg)
	}
	sid := idOf(stg)

	st, approved := c.do("POST", "/api/admin/staging/"+sid+"/approve", nil)
	expect(t, st, 200, approved)
	if approved["status"] != "registered" || uint64(approved["appliedId"].(float64)) != targetID {
		t.Fatalf("approved: %v", approved)
	}

	st, got := c.do("GET", "/api/admin/data/monster/"+strconv.FormatUint(targetID, 10), nil)
	expect(t, st, 200, got)
	vals := got["values"].(map[string]any)
	if vals["name"] != "リオレイア" || vals["name_en"] != "Rathian" {
		t.Fatalf("updated record values: %v", vals)
	}

	st, audits := c.do("GET", "/api/admin/audit?table=monster&operation=update", nil)
	expect(t, st, 200, audits)
	items := audits["items"].([]any)
	if len(items) != 1 || uint64(items[0].(map[string]any)["stagingId"].(float64)) != uint64(stg["id"].(float64)) {
		t.Fatalf("audit for staging update: %v", audits)
	}

	// 存在しない targetId を指す update ステージングは、作成はできても承認時に 404 で pending のまま
	st, missingTargetStg := c.do("POST", "/api/admin/staging", map[string]any{
		"jobId":     "job-upd-missing",
		"resource":  "monster",
		"operation": "update",
		"targetId":  99999,
		"extracted": map[string]any{"name_en": "Ghost"},
	})
	expect(t, st, 201, missingTargetStg)
	msid := idOf(missingTargetStg)
	st, body := c.do("POST", "/api/admin/staging/"+msid+"/approve", nil)
	expect(t, st, 404, body)
	st, stillPending := c.do("GET", "/api/admin/staging/"+msid, nil)
	expect(t, st, 200, stillPending)
	if stillPending["status"] != "pending" {
		t.Fatalf("failed approve must keep pending: %v", stillPending)
	}
}

func TestValidationTypoColumnsAndSoftDeletedRef(t *testing.T) {
	c, _, _ := newClient(t)

	// weapon の誤字カラム (rarity -> rarerity, sharpness -> shapness) が API 名で作成・更新・取得できる
	st, wp := c.do("POST", "/api/admin/data/weapon", map[string]any{
		"values": map[string]any{"weapon_id": "w1", "name": "飛竜刀", "rarity": "7", "sharpness": "白"},
	})
	expect(t, st, 201, wp)
	wid := idOf(wp)
	st, wpGet := c.do("GET", "/api/admin/data/weapon/"+wid, nil)
	expect(t, st, 200, wpGet)
	if wpGet["values"].(map[string]any)["rarity"] != "7" || wpGet["values"].(map[string]any)["sharpness"] != "白" {
		t.Fatalf("weapon values: %v", wpGet)
	}

	// part の誤字カラム (description -> decription)
	st, mon := c.do("POST", "/api/admin/data/monster", map[string]any{
		"values": map[string]any{"monster_id": "m-ref", "name": "ナルガクルガ"},
	})
	expect(t, st, 201, mon)
	mid := idOf(mon)

	st, pt := c.do("POST", "/api/admin/data/part", map[string]any{
		"values": map[string]any{"part_id": "p1", "monster_id": "m-ref", "description": "刃翼"},
	})
	expect(t, st, 201, pt)
	if pt["values"].(map[string]any)["description"] != "刃翼" {
		t.Fatalf("part values: %v", pt)
	}

	// 親モンスターを論理削除したあとは、子から参照できない (422)
	st, _ = c.do("DELETE", "/api/admin/data/monster/"+mid, nil)
	expect(t, st, 204, nil)
	st, body := c.do("POST", "/api/admin/data/field", map[string]any{
		"values": map[string]any{"field_id": "f1", "name": "古代樹の森", "monster_id": "m-ref"},
	})
	expect(t, st, 422, body)
	fields := body["error"].(map[string]any)["fields"].([]any)
	if fields[0].(map[string]any)["field"] != "monster_id" {
		t.Fatalf("expected monster_id error, got %v", fields)
	}
}

func TestAuditFiltersAndFailedWrites(t *testing.T) {
	c, _, _ := newClientWith(t, func(cfg *config.Config) {
		cfg.Auth.AllowedSubs = []string{"sub-owner", "sub-second"}
		cfg.Auth.AllowedEmails = []string{"owner@example.com", "second@example.com"}
	})

	t0 := time.Now().UTC().Add(-time.Second)
	st, m1 := c.do("POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"monster_id": "m-a1", "name": "A1"}})
	expect(t, st, 201, m1)

	// 別操作者に切り替え
	c.sub, c.em = "sub-second", "second@example.com"
	st, m2 := c.do("POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"monster_id": "m-a2", "name": "A2"}})
	expect(t, st, 201, m2)
	st, _ = c.do("PUT", "/api/admin/data/monster/"+idOf(m2), map[string]any{"values": map[string]any{"element": "雷"}})
	expect(t, st, 200, nil)
	t1 := time.Now().UTC().Add(time.Second)

	// 失敗した書き込みは監査ログに残らない
	st, _ = c.do("POST", "/api/admin/data/monster", map[string]any{"values": map[string]any{"name": "missing-id"}})
	expect(t, st, 422, nil)
	st, _ = c.do("DELETE", "/api/admin/data/monster/99999", nil)
	expect(t, st, 404, nil)

	// actor=sub / email の両方で絞れる
	st, byEmail := c.do("GET", "/api/admin/audit?actor=second@example.com", nil)
	expect(t, st, 200, byEmail)
	if byEmail["total"].(float64) != 2 {
		t.Fatalf("byEmail total = %v, want 2", byEmail["total"])
	}
	st, bySub := c.do("GET", "/api/admin/audit?actor=sub-owner", nil)
	expect(t, st, 200, bySub)
	if bySub["total"].(float64) != 1 {
		t.Fatalf("bySub total = %v, want 1", bySub["total"])
	}

	// from / to の範囲指定（未来範囲は 0 件、t0..t1 は 3 件）
	fromStr := t0.Format(time.RFC3339)
	toStr := t1.Format(time.RFC3339)
	st, inRange := c.do("GET", "/api/admin/audit?from="+fromStr+"&to="+toStr, nil)
	expect(t, st, 200, inRange)
	if inRange["total"].(float64) != 3 {
		t.Fatalf("inRange total = %v, want 3", inRange["total"])
	}
	future := time.Now().UTC().Add(time.Hour).Format(time.RFC3339)
	st, outRange := c.do("GET", "/api/admin/audit?from="+future, nil)
	expect(t, st, 200, outRange)
	if outRange["total"].(float64) != 0 {
		t.Fatalf("future range total = %v, want 0", outRange["total"])
	}

	// ページングと降順
	st, page1 := c.do("GET", "/api/admin/audit?page=1&pageSize=2", nil)
	expect(t, st, 200, page1)
	st, page2 := c.do("GET", "/api/admin/audit?page=2&pageSize=2", nil)
	expect(t, st, 200, page2)
	p1Items := page1["items"].([]any)
	p2Items := page2["items"].([]any)
	if len(p1Items) != 2 || len(p2Items) != 1 {
		t.Fatalf("paging len = %d, %d", len(p1Items), len(p2Items))
	}
	if p1Items[0].(map[string]any)["operation"] != "update" || p2Items[0].(map[string]any)["actorSub"] != "sub-owner" {
		t.Fatalf("expected newest-first order: p1=%v p2=%v", p1Items, p2Items)
	}
}
