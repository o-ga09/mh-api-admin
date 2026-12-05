package httpapi_test

import (
	"context"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/extract"
)

func withVertex(c *config.Config) {
	withR2(c)
	c.Vertex = config.Vertex{Project: "proj", Location: "global", Model: "gemini-4-hydrogen"}
	c.Extract = config.Extract{
		Concurrency: 1, PollInterval: 1e7, Timeout: 6e10, MaxAttempts: 2, DailyLimit: 3, MaxInputBytes: 1 << 20,
		ShutdownGrace: 6e10, RetryBackoff: 1e6, HeartbeatEvery: 1e8, StaleAfter: 6e10,
	}
}

func uploadMedia(t *testing.T, c *client, kind, filename, contentType string) float64 {
	t.Helper()
	st, body := c.do("POST", "/api/admin/media/upload-url", map[string]any{"kind": kind, "filename": filename, "contentType": contentType, "size": 4})
	expect(t, st, 201, body)
	return body["media"].(map[string]any)["id"].(float64)
}

// 素材のアップロード → 抽出ジョブの作成 → ワーカーの実行 → レビュー（修正）→ 承認、を HTTP（署名つき）で通す。
// Vertex AI と R2 の実体はフェイク。
func TestExtractionFlow(t *testing.T) {
	c, _, a := newClientWith(t, withVertex)
	fake := &extract.Fake{Respond: func(context.Context, extract.Input) (*extract.Output, error) {
		return &extract.Output{Text: `{"candidates":[{"monster_id":"m9","name":"リオレウス"},{"monster_id":"m9"}]}`}, nil
	}}
	fetcher := &extract.FakeFetcher{Objects: map[string][]byte{}}
	a.Extract.Extractor, a.Extract.Fetcher = fake, fetcher

	mediaID := uploadMedia(t, c, "image", "rathalos.png", "image/png")
	st, body := c.do("GET", "/api/admin/media?kind=image", nil)
	expect(t, st, 200, body)
	media := body["items"].([]any)[0].(map[string]any)
	if body["total"].(float64) != 1 || media["id"].(float64) != mediaID {
		t.Fatalf("media list: %v", body)
	}
	fetcher.Objects[media["key"].(string)] = []byte("png")

	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster", "note": "火属性"})
	expect(t, st, 201, body)
	if body["status"] != "uploaded" || body["model"] != "gemini-4-hydrogen" || body["resource"] != "monster" || body["media"].(map[string]any)["id"].(float64) != mediaID {
		t.Fatalf("created job: %v", body)
	}
	jobID := idOf(body)

	if ran, err := a.Worker.RunOnce(ctxWith()); err != nil || !ran {
		t.Fatalf("worker: %v %v", ran, err)
	}
	st, body = c.do("GET", "/api/admin/extraction/jobs/"+jobID, nil)
	expect(t, st, 200, body)
	if body["status"] != "extracted" || body["candidates"].(float64) != 2 || body["review"].(map[string]any)["pending"].(float64) != 2 {
		t.Fatalf("extracted job: %v", body)
	}

	st, body = c.do("GET", "/api/admin/staging?jobId="+jobID, nil)
	expect(t, st, 200, body)
	items := body["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("staging: %v", body)
	}
	// 新しい順なので、2 件目の候補（name が無い）が先頭。検証エラーを持つ
	bad := items[0].(map[string]any)
	if bad["validationErrors"] == nil {
		t.Fatalf("candidate without name must carry validation errors: %v", bad)
	}
	badID := idOf(bad)

	// 承認は検証エラーのままだと 422、修正後の保存で通る
	st, body = c.do("POST", "/api/admin/staging/"+badID+"/approve", nil)
	expect(t, st, 422, body)
	st, body = c.do("PUT", "/api/admin/staging/"+badID+"/corrected", map[string]any{"corrected": map[string]any{"monster_id": "m10", "name": "リオレイア"}})
	expect(t, st, 200, body)
	if body["validationErrors"] != nil || body["corrected"] == nil || body["payload"].(map[string]any)["name"] != "リオレイア" {
		t.Fatalf("corrected: %v", body)
	}
	st, body = c.do("POST", "/api/admin/staging/"+badID+"/approve", nil)
	expect(t, st, 200, body)

	st, body = c.do("PUT", "/api/admin/staging/"+badID+"/corrected", map[string]any{"corrected": map[string]any{"name": "x"}})
	expect(t, st, 409, body)

	// 残りの候補を却下すると、ジョブは registered（1 件以上を本番へ反映）になる
	st, body = c.do("POST", "/api/admin/staging/"+idOf(items[1].(map[string]any))+"/reject", map[string]any{"reason": "重複"})
	expect(t, st, 200, body)
	st, body = c.do("GET", "/api/admin/extraction/jobs?status=registered", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 || body["items"].([]any)[0].(map[string]any)["status"] != "registered" {
		t.Fatalf("registered list: %v", body)
	}
}

func TestExtractionJobErrorsAndRetry(t *testing.T) {
	c, _, a := newClientWith(t, withVertex)
	failing := true
	fake := &extract.Fake{Respond: func(context.Context, extract.Input) (*extract.Output, error) {
		if failing {
			return nil, &extract.Failure{Reason: "入力を受け付けませんでした"}
		}
		return &extract.Output{Text: `{"candidates":[{"monster_id":"m1","name":"a"}]}`}, nil
	}}
	fetcher := &extract.FakeFetcher{Objects: map[string][]byte{}}
	a.Extract.Extractor, a.Extract.Fetcher = fake, fetcher

	// 入力の検証
	st, body := c.do("POST", "/api/admin/extraction/jobs", map[string]any{"resource": "monster"})
	expect(t, st, 422, body)
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": 999, "resource": "monster"})
	expect(t, st, 422, body)
	mediaID := uploadMedia(t, c, "image", "a.png", "image/png")
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "nope"})
	expect(t, st, 422, body)
	gif := uploadMedia(t, c, "image", "a.gif", "image/gif")
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": gif, "resource": "monster"})
	expect(t, st, 422, body)
	st, body = c.do("GET", "/api/admin/extraction/jobs?status=bogus", nil)
	expect(t, st, 422, body)
	st, body = c.do("GET", "/api/admin/extraction/jobs/abc", nil)
	expect(t, st, 400, body)
	st, body = c.do("GET", "/api/admin/extraction/jobs/999", nil)
	expect(t, st, 404, body)
	st, body = c.do("POST", "/api/admin/extraction/jobs/999/retry", nil)
	expect(t, st, 404, body)

	// 失敗 → 再試行（失敗以外の再試行は 409）
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster"})
	expect(t, st, 201, body)
	jobID := idOf(body)
	st, body = c.do("POST", "/api/admin/extraction/jobs/"+jobID+"/retry", nil)
	expect(t, st, 409, body)
	a.Extract.Fetcher = &extract.FakeFetcher{Objects: map[string][]byte{}}
	media, _ := a.Extract.Media.Get(a.Conns.Read, uint64(mediaID))
	a.Extract.Fetcher.(*extract.FakeFetcher).Objects[media.ObjectKey] = []byte("png")
	if _, err := a.Worker.RunOnce(ctxWith()); err != nil {
		t.Fatal(err)
	}
	st, body = c.do("GET", "/api/admin/extraction/jobs?status=failed", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 || body["items"].([]any)[0].(map[string]any)["failureReason"] != "入力を受け付けませんでした" {
		t.Fatalf("failed list: %v", body)
	}
	failing = false
	st, body = c.do("POST", "/api/admin/extraction/jobs/"+jobID+"/retry", nil)
	expect(t, st, 200, body)
	if body["status"] != "uploaded" || body["failureReason"] != nil {
		t.Fatalf("retried: %v", body)
	}
	if _, err := a.Worker.RunOnce(ctxWith()); err != nil {
		t.Fatal(err)
	}
	st, body = c.do("GET", "/api/admin/extraction/jobs/"+jobID, nil)
	expect(t, st, 200, body)
	if body["status"] != "extracted" || body["attempts"].(float64) != 2 {
		t.Fatalf("after retry: %v", body)
	}

	// 1 日の上限（DailyLimit = 3。同じジョブの再試行は 1 件）→ 4 件目は 429
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster"})
	expect(t, st, 201, body)
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster"})
	expect(t, st, 201, body)
	st, body = c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster"})
	expect(t, st, 429, body)
	if body["error"].(map[string]any)["code"] != "rate_limited" {
		t.Fatalf("429 body: %v", body)
	}
}

// Vertex AI（VERTEX_PROJECT）が未設定のときは、ジョブの作成・再試行が 503 になり、状態を偽らない。
// 一覧・取得と、素材の一覧は DB だけで動く。
func TestExtractionUnavailableWithoutVertex(t *testing.T) {
	c, _, _ := newClientWith(t, withR2)
	mediaID := uploadMedia(t, c, "image", "a.png", "image/png")

	st, body := c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster"})
	expect(t, st, 503, body)
	if body["error"].(map[string]any)["code"] != "unavailable" {
		t.Fatalf("503 body: %v", body)
	}
	st, body = c.do("POST", "/api/admin/extraction/jobs/1/retry", nil)
	expect(t, st, 503, body)
	st, body = c.do("GET", "/api/admin/extraction/jobs", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 0 {
		t.Fatalf("no jobs must exist: %v", body)
	}
	st, body = c.do("GET", "/api/admin/media", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 1 {
		t.Fatalf("media list: %v", body)
	}
}

func TestSaveCorrectedAndMediaListInputErrors(t *testing.T) {
	c, _, _ := newClient(t)
	st, body := c.do("PUT", "/api/admin/staging/1/corrected", map[string]any{})
	expect(t, st, 422, body) // corrected のキーが無い
	st, body = c.do("PUT", "/api/admin/staging/0/corrected", map[string]any{"corrected": nil})
	expect(t, st, 422, body)
	st, body = c.do("PUT", "/api/admin/staging/999/corrected", map[string]any{"corrected": map[string]any{"name": "x"}})
	expect(t, st, 404, body)
	st, body = c.do("PUT", "/api/admin/staging/999/corrected", map[string]any{"corrected": []any{1}})
	expect(t, st, 422, body)
	st, body = c.do("GET", "/api/admin/media?kind=audio", nil)
	expect(t, st, 422, body)
	st, body = c.do("GET", "/api/admin/media?pageSize=101", nil)
	expect(t, st, 422, body)
}
