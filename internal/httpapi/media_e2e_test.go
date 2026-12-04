package httpapi_test

import (
	"net/url"
	"strings"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/config"
)

func withR2(c *config.Config) {
	c.R2 = config.R2{
		AccountID: "acct123", AccessKeyID: "AKIATEST", SecretAccessKey: "super-secret-key", Bucket: "mh-api-admin-media",
		UploadExpiry: 10 * 60e9, ViewExpiry: 5 * 60e9, MaxImageBytes: 1 << 20, MaxVideoBytes: 1 << 30,
	}
}

func TestMediaUploadAndView(t *testing.T) {
	c, env, _ := newClientWith(t, withR2)

	st, body := c.do("POST", "/api/admin/media/upload-url", map[string]any{
		"kind": "image", "filename": "boss screen.PNG", "contentType": "image/png", "size": 2048,
	})
	expect(t, st, 201, body)
	m := body["media"].(map[string]any)
	key := m["key"].(string)
	if !strings.HasPrefix(key, "images/") || !strings.HasSuffix(key, ".png") || strings.Contains(key, "boss") || m["filename"] != "boss screen.PNG" ||
		m["contentType"] != "image/png" || m["size"].(float64) != 2048 || m["kind"] != "image" {
		t.Fatalf("media: %v", m)
	}
	u, err := url.Parse(body["url"].(string))
	if err != nil || u.Host != "acct123.r2.cloudflarestorage.com" || u.Path != "/mh-api-admin-media/"+key || u.Query().Get("X-Amz-Expires") != "600" {
		t.Fatalf("url: %v (%v)", body["url"], err)
	}
	if body["method"] != "PUT" || body["headers"].(map[string]any)["Content-Type"] != "image/png" || body["expiresAt"] == nil {
		t.Fatalf("response: %v", body)
	}
	if strings.Contains(body["url"].(string), "super-secret-key") {
		t.Fatal("secret leaked in url")
	}
	var stored string
	if err := env.Conns.Read.Table(env.Config.DB.AdminName+".media_asset").Select("object_key").Where("id = ?", m["id"]).Scan(&stored).Error; err != nil || stored != key {
		t.Fatalf("stored key %q (%v)", stored, err)
	}

	id := idOf(m)
	st, body = c.do("GET", "/api/admin/media/"+id+"/url", nil)
	expect(t, st, 200, body)
	u, _ = url.Parse(body["url"].(string))
	if u.Path != "/mh-api-admin-media/"+key || u.Query().Get("X-Amz-Expires") != "300" || body["media"].(map[string]any)["key"] != key {
		t.Fatalf("view: %v", body)
	}
	st, body = c.do("GET", "/api/admin/media/9999/url", nil)
	expect(t, st, 404, body)
}

func TestMediaErrors(t *testing.T) {
	c, _, _ := newClientWith(t, withR2)
	ok := func() map[string]any {
		return map[string]any{"kind": "image", "filename": "a.png", "contentType": "image/png", "size": 10}
	}
	cases := map[string]func(map[string]any){
		"unknown kind":  func(m map[string]any) { m["kind"] = "audio" },
		"bad type":      func(m map[string]any) { m["contentType"] = "text/html" },
		"path filename": func(m map[string]any) { m["filename"] = "../../a.png" },
		"ext mismatch":  func(m map[string]any) { m["filename"] = "a.mp4" },
		"too big":       func(m map[string]any) { m["size"] = 1<<20 + 1 },
		"zero size":     func(m map[string]any) { m["size"] = 0 },
		"missing kind":  func(m map[string]any) { delete(m, "kind") },
		"missing name":  func(m map[string]any) { delete(m, "filename") },
		"negative size": func(m map[string]any) { m["size"] = -5 },
	}
	for name, mut := range cases {
		t.Run(name, func(t *testing.T) {
			b := ok()
			mut(b)
			st, body := c.do("POST", "/api/admin/media/upload-url", b)
			expect(t, st, 422, body)
		})
	}
	st, body := c.do("GET", "/api/admin/media/0/url", nil)
	expect(t, st, 422, body)
}

func TestMediaUnavailableWithoutR2(t *testing.T) {
	c, _, _ := newClient(t)
	st, body := c.do("POST", "/api/admin/media/upload-url", map[string]any{"kind": "image", "filename": "a.png", "contentType": "image/png", "size": 10})
	expect(t, st, 503, body)
	if body["error"].(map[string]any)["code"] != "unavailable" {
		t.Fatalf("body: %v", body)
	}
	st, body = c.do("GET", "/api/admin/media/1/url", nil)
	expect(t, st, 503, body)
	// 他の API は動く
	st, body = c.do("GET", "/api/admin/staging", nil)
	expect(t, st, 200, body)
}

func TestCreateStagingLinksMediaAndJob(t *testing.T) {
	c, _, _ := newClientWith(t, withR2)
	st, body := c.do("POST", "/api/admin/media/upload-url", map[string]any{"kind": "video", "filename": "clip.mp4", "contentType": "video/mp4", "size": 5000})
	expect(t, st, 201, body)
	mediaID := body["media"].(map[string]any)["id"]

	st, body = c.do("POST", "/api/admin/staging", map[string]any{
		"jobId": "job-42", "resource": "monster", "mediaId": mediaID,
		"extracted": map[string]any{"monster_id": "m1", "name": "リオレウス"},
	})
	expect(t, st, 201, body)
	if body["status"] != "pending" || body["jobId"] != "job-42" || body["mediaId"] != mediaID || body["operation"] != "create" ||
		body["appliedId"] != nil || body["payload"].(map[string]any)["name"] != "リオレウス" {
		t.Fatalf("created: %v", body)
	}
	id := idOf(body)

	// 一覧・取得と整合し、承認できる
	st, body = c.do("GET", "/api/admin/staging?status=pending&jobId=job-42", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 || body["items"].([]any)[0].(map[string]any)["mediaId"] != mediaID {
		t.Fatalf("list: %v", body)
	}
	st, body = c.do("POST", "/api/admin/staging/"+id+"/approve", nil)
	expect(t, st, 200, body)
	if body["status"] != "registered" || body["mediaId"] != mediaID {
		t.Fatalf("approve: %v", body)
	}
	_, body = c.do("GET", "/api/admin/data/monster", nil)
	if body["total"].(float64) != 1 {
		t.Fatalf("approved monster missing: %v", body)
	}

	// 素材なし・形式エラーつきでも登録できる（validationErrors に残る）
	st, body = c.do("POST", "/api/admin/staging", map[string]any{"jobId": "job-42", "resource": "item", "extracted": map[string]any{"name": "x"}})
	expect(t, st, 201, body)
	if body["mediaId"] != nil || body["validationErrors"] == nil {
		t.Fatalf("invalid extracted: %v", body)
	}
}

func TestCreateStagingErrors(t *testing.T) {
	c, _, _ := newClient(t)
	ex := map[string]any{"name": "x"}
	cases := []struct {
		name   string
		body   map[string]any
		status int
	}{
		{"no job", map[string]any{"resource": "item", "extracted": ex}, 422},
		{"long job", map[string]any{"jobId": strings.Repeat("j", 65), "resource": "item", "extracted": ex}, 422},
		{"no resource", map[string]any{"jobId": "j", "extracted": ex}, 422},
		{"no extracted", map[string]any{"jobId": "j", "resource": "item"}, 422},
		{"bad operation", map[string]any{"jobId": "j", "resource": "item", "operation": "delete", "extracted": ex}, 422},
		{"zero media", map[string]any{"jobId": "j", "resource": "item", "mediaId": 0, "extracted": ex}, 422},
		{"unknown media", map[string]any{"jobId": "j", "resource": "item", "mediaId": 12345, "extracted": ex}, 422},
		{"unknown resource", map[string]any{"jobId": "j", "resource": "nope", "extracted": ex}, 400},
		{"update without target", map[string]any{"jobId": "j", "resource": "item", "operation": "update", "extracted": ex}, 400},
		{"extracted not object", map[string]any{"jobId": "j", "resource": "item", "extracted": []int{1}}, 400},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, body := c.do("POST", "/api/admin/staging", tc.body)
			expect(t, st, tc.status, body)
		})
	}
	_, body := c.do("GET", "/api/admin/staging", nil)
	if body["total"].(float64) != 0 {
		t.Fatalf("rejected requests must not be stored: %v", body)
	}
}
