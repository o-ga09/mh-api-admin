package httpapi_test

import (
	"bufio"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
)

// openStream は署名付きで SSE を開く。
func (c *client) openStream(target string) *http.Response {
	c.t.Helper()
	req, _ := http.NewRequestWithContext(c.t.Context(), "GET", c.srv.URL+target, nil)
	now := time.Now()
	req.Header.Set(middleware.HeaderSub, c.sub)
	req.Header.Set(middleware.HeaderEmail, c.em)
	req.Header.Set(middleware.HeaderTimestamp, strconv.FormatInt(now.Unix(), 10))
	req.Header.Set(middleware.HeaderSignature, middleware.Sign(c.sec, now, c.sub, c.em, "GET", target))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	c.t.Cleanup(func() { _ = resp.Body.Close() })
	return resp
}

// readEvent は次の SSE イベント（コメント行は読み飛ばす）の名前とデータを返す。閉じられていれば ok=false。
func readEvent(t *testing.T, r *bufio.Reader) (name string, data map[string]any, ok bool) {
	t.Helper()
	var raw string
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return "", nil, false
		}
		line = strings.TrimRight(line, "\r\n")
		switch {
		case strings.HasPrefix(line, "event: "):
			name = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			raw = strings.TrimPrefix(line, "data: ")
		case line == "" && name != "":
			if err := json.Unmarshal([]byte(raw), &data); err != nil {
				t.Fatalf("event data %q: %v", raw, err)
			}
			return name, data, true
		}
	}
}

// 抽出中の途中状態が SSE で流れ、失敗・完了で最後のイベントを送って閉じる。
func TestExtractionEvents(t *testing.T) {
	c, env, a := newClientWith(t, withVertex)
	a.Server.EventInterval = 10 * time.Millisecond
	a.Extract.Extractor, a.Extract.Fetcher = &extract.Fake{}, &extract.FakeFetcher{Objects: map[string][]byte{}}

	mediaID := uploadMedia(t, c, "video", "a.mp4", "video/mp4")
	st, body := c.do("POST", "/api/admin/extraction/jobs", map[string]any{"mediaId": mediaID, "resource": "monster"})
	expect(t, st, 201, body)
	jobID := idOf(body)
	id, _ := strconv.ParseUint(jobID, 10, 64)
	now := time.Now().UTC()
	jobs := a.Extract.Jobs
	if ok, err := jobs.Claim(env.Conns.Write, id, now); err != nil || !ok {
		t.Fatalf("claim: %v %v", ok, err)
	}
	sec := 2.5
	partial := `[{"fields":{"name":"リオレウス"},"closed":false,"sec":2.5}]`
	if err := jobs.Progress(env.Conns.Write, id, &sec, partial, now); err != nil {
		t.Fatal(err)
	}

	resp := c.openStream("/api/admin/extraction/jobs/" + jobID + "/events")
	if resp.StatusCode != 200 || !strings.HasPrefix(resp.Header.Get("Content-Type"), "text/event-stream") {
		t.Fatalf("status %d, content-type %q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	r := bufio.NewReader(resp.Body)
	name, ev, ok := readEvent(t, r)
	cands, _ := ev["candidates"].([]any)
	if !ok || name != "progress" || ev["status"] != "extracting" || ev["progressSec"] != 2.5 || len(cands) != 1 {
		t.Fatalf("first event: %q %v", name, ev)
	}
	if f := cands[0].(map[string]any)["fields"].(map[string]any); f["name"] != "リオレウス" {
		t.Errorf("fields: %v", f)
	}

	// 進捗が進むと次のイベントが来る
	sec = 6
	if err := jobs.Progress(env.Conns.Write, id, &sec, `[{"fields":{"name":"リオレウス"},"closed":true,"sec":6}]`, now.Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	if name, ev, ok = readEvent(t, r); !ok || name != "progress" || ev["progressSec"] != 6.0 {
		t.Fatalf("second event: %q %v", name, ev)
	}

	// 失敗すると failed を送って閉じる
	if err := jobs.Fail(env.Conns.Write, id, "だめでした", nil, nil, now.Add(2*time.Second)); err != nil {
		t.Fatal(err)
	}
	if name, ev, ok = readEvent(t, r); !ok || name != "failed" || ev["failureReason"] != "だめでした" {
		t.Fatalf("final event: %q %v", name, ev)
	}
	if _, _, ok = readEvent(t, r); ok {
		t.Error("stream should be closed after the final event")
	}

	// 存在しないジョブは通常の 404（ストリームを始めない）
	st, body = c.do("GET", "/api/admin/extraction/jobs/999999/events", nil)
	expect(t, st, 404, body)
}
