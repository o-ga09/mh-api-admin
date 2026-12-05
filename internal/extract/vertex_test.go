package extract

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"google.golang.org/genai"

	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/model"
)

// Vertex AI の代わりに httptest のサーバーへ向けて、SDK が組み立てるリクエストを検証する（実 Vertex AI には接続しない）。
func newVertexAgainst(t *testing.T, handler http.HandlerFunc) *Vertex {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	cfg := config.Vertex{Project: "proj-1", Location: "us", Model: "gemini-4-hydrogen", ThinkingLevel: "low"}
	v := NewVertex(cfg)
	v.newClient = func(ctx context.Context, c config.Vertex) (*genai.Client, error) {
		return genai.NewClient(ctx, &genai.ClientConfig{
			Backend: genai.BackendVertexAI, Project: c.Project, Location: c.Location,
			HTTPClient: srv.Client(), HTTPOptions: genai.HTTPOptions{BaseURL: srv.URL},
		})
	}
	return v
}

func TestVertexExtract_SendsMediaSchemaAndThinkingLevel(t *testing.T) {
	var path string
	var body map[string]any
	v := newVertexAgainst(t, func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"candidates":[{"content":{"role":"model","parts":[{"text":"{\"candidates\":[]}"}]},"finishReason":"STOP"}],
			"usageMetadata":{"promptTokenCount":1200,"candidatesTokenCount":34}}`)
	})
	res, _ := model.Lookup("monster")
	out, err := v.Extract(t.Context(), Input{
		Instruction: Instruction(res), Prompt: Prompt(res, ""), Schema: SchemaFor(res),
		Media: Media{Kind: model.MediaVideo, ContentType: "video/mp4", Data: []byte("video-bytes")},
	})
	if err != nil {
		t.Fatal(err)
	}
	if out.Text != `{"candidates":[]}` || out.Usage.InputTokens != 1200 || out.Usage.OutputTokens != 34 {
		t.Fatalf("output: %+v", out)
	}
	if !strings.HasSuffix(path, "/projects/proj-1/locations/us/publishers/google/models/gemini-4-hydrogen:generateContent") {
		t.Errorf("path = %s", path)
	}
	gc := body["generationConfig"].(map[string]any)
	if gc["responseMimeType"] != "application/json" || gc["responseJsonSchema"] == nil || gc["responseSchema"] != nil {
		t.Errorf("generationConfig: %v", gc)
	}
	if gc["thinkingConfig"].(map[string]any)["thinkingLevel"] != "LOW" {
		t.Errorf("thinkingConfig: %v", gc["thinkingConfig"])
	}
	parts := body["contents"].([]any)[0].(map[string]any)["parts"].([]any)
	inline := parts[0].(map[string]any)["inlineData"].(map[string]any)
	if inline["mimeType"] != "video/mp4" {
		t.Errorf("inlineData: %v", inline)
	}
	if got, _ := base64.StdEncoding.DecodeString(inline["data"].(string)); string(got) != "video-bytes" {
		t.Errorf("video must be passed through as-is, got %q", got)
	}
	if body["systemInstruction"] == nil {
		t.Error("systemInstruction is missing")
	}
}

func TestVertexExtract_MapsErrors(t *testing.T) {
	cases := []struct {
		name      string
		status    int
		body      string
		retryable bool
		reason    string
	}{
		{"400 入力不正", 400, `{"error":{"code":400,"message":"input token count exceeds the maximum","status":"INVALID_ARGUMENT"}}`, false, "入力トークン上限"},
		{"403 権限", 403, `{"error":{"code":403,"message":"denied","status":"PERMISSION_DENIED"}}`, false, "認証・権限"},
		{"404 モデルなし", 404, `{"error":{"code":404,"message":"not found","status":"NOT_FOUND"}}`, false, "VERTEX_MODEL"},
		{"429 クォータ", 429, `{"error":{"code":429,"message":"quota","status":"RESOURCE_EXHAUSTED"}}`, true, "クォータ"},
		{"503 一時的", 503, `{"error":{"code":503,"message":"unavailable","status":"UNAVAILABLE"}}`, true, "一時的"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			v := newVertexAgainst(t, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(c.status)
				_, _ = io.WriteString(w, c.body)
			})
			_, err := v.Extract(t.Context(), Input{Schema: map[string]any{"type": "object"}, Media: Media{ContentType: "image/png", Data: []byte("x")}})
			var f *Failure
			if !errors.As(err, &f) {
				t.Fatalf("err = %v, want *Failure", err)
			}
			if f.Retryable != c.retryable || !strings.Contains(f.Reason, c.reason) {
				t.Errorf("failure = %+v, want retryable=%v reason~%q", f, c.retryable, c.reason)
			}
		})
	}
}

func TestVertexExtract_BlockedPromptAndEarlyFinish(t *testing.T) {
	cases := map[string]struct {
		body      string
		retryable bool
	}{
		"ブロック":       {`{"promptFeedback":{"blockReason":"SAFETY"}}`, false},
		"MAX_TOKENS": {`{"candidates":[{"content":{"role":"model","parts":[{"text":"{\"cand"}]},"finishReason":"MAX_TOKENS"}]}`, true},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			v := newVertexAgainst(t, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = io.WriteString(w, c.body)
			})
			_, err := v.Extract(t.Context(), Input{Schema: map[string]any{"type": "object"}, Media: Media{ContentType: "image/png", Data: []byte("x")}})
			var f *Failure
			if !errors.As(err, &f) || f.Retryable != c.retryable {
				t.Fatalf("err = %v, want Failure retryable=%v", err, c.retryable)
			}
		})
	}
}

func TestVertexExtract_ClientCreationFailureIsAFailureNotAPanic(t *testing.T) {
	v := NewVertex(config.Vertex{Project: "p", Location: "global", Model: "m"})
	calls := 0
	v.newClient = func(context.Context, config.Vertex) (*genai.Client, error) {
		calls++
		return nil, errors.New("could not find default credentials")
	}
	for range 2 {
		_, err := v.Extract(t.Context(), Input{})
		var f *Failure
		if !errors.As(err, &f) || f.Retryable || !strings.Contains(f.Reason, "GOOGLE_APPLICATION_CREDENTIALS") {
			t.Fatalf("err = %v", err)
		}
	}
	if calls != 2 {
		t.Errorf("client creation must be retried on the next call, calls = %d", calls)
	}
}

func TestThinkingLevel(t *testing.T) {
	for in, want := range map[string]genai.ThinkingLevel{
		"minimal": genai.ThinkingLevelMinimal, "low": genai.ThinkingLevelLow, "medium": genai.ThinkingLevelMedium,
		"high": genai.ThinkingLevelHigh, "xhigh": genai.ThinkingLevelXhigh, "": "",
	} {
		if got := thinkingLevel(in); got != want {
			t.Errorf("thinkingLevel(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestVertexExtractStream_ForwardsAccumulatedText(t *testing.T) {
	var path, query string
	v := newVertexAgainst(t, func(w http.ResponseWriter, r *http.Request) {
		path, query = r.URL.Path, r.URL.RawQuery
		w.Header().Set("Content-Type", "text/event-stream")
		for _, chunk := range []string{
			`{"candidates":[{"content":{"role":"model","parts":[{"text":"{\"candidates\":[{\"name\":\"リ"}]}}]}`,
			`{"candidates":[{"content":{"role":"model","parts":[{"text":"オ\"}]}"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5}}`,
		} {
			_, _ = io.WriteString(w, "data: "+chunk+"\n\n")
			w.(http.Flusher).Flush()
		}
	})
	res, _ := model.Lookup("monster")
	var seen []string
	out, err := v.ExtractStream(t.Context(), Input{
		Instruction: Instruction(res), Prompt: Prompt(res, ""), Schema: SchemaFor(res),
		Media: Media{Kind: model.MediaVideo, ContentType: "video/mp4", Data: []byte("v")},
	}, func(text string) { seen = append(seen, text) })
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasSuffix(path, ":streamGenerateContent") || !strings.Contains(query, "alt=sse") {
		t.Errorf("path = %s?%s", path, query)
	}
	// 届くたびに累積の全文が渡り、最後の全文が Output になる
	if len(seen) != 2 || !strings.HasPrefix(seen[1], seen[0]) || out.Text != seen[1] {
		t.Fatalf("seen = %q, out = %q", seen, out.Text)
	}
	if ParsePartial(out.Text)[0].Fields["name"] != "リオ" || out.Usage.InputTokens != 10 || out.Usage.OutputTokens != 5 {
		t.Errorf("output: %+v", out)
	}
}

func TestVertexExtractStream_MapsErrors(t *testing.T) {
	v := newVertexAgainst(t, func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(429)
		_, _ = io.WriteString(w, `{"error":{"code":429,"message":"quota","status":"RESOURCE_EXHAUSTED"}}`)
	})
	res, _ := model.Lookup("monster")
	_, err := v.ExtractStream(t.Context(), Input{Schema: SchemaFor(res), Media: Media{ContentType: "image/png", Data: []byte("x")}}, nil)
	var f *Failure
	if !errors.As(err, &f) || !f.Retryable {
		t.Fatalf("err = %v, want a retryable Failure", err)
	}
}
