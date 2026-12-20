package extract

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"

	"google.golang.org/genai"

	"github.com/o-ga09/mh-api-admin/internal/config"
)

// Vertex は Vertex AI（google.golang.org/genai の Vertex バックエンド）で抽出する。
// 認証はアプリケーションのデフォルト認証情報（GOOGLE_APPLICATION_CREDENTIALS のサービスアカウントキーなど）。
// クライアントは最初の呼び出しで作る（認証情報が無くても起動は失敗せず、ジョブが理由つきで失敗する）。
type Vertex struct {
	cfg       config.Vertex
	newClient func(ctx context.Context, cfg config.Vertex) (*genai.Client, error)

	mu     sync.Mutex
	client *genai.Client
}

func NewVertex(cfg config.Vertex) *Vertex {
	return &Vertex{cfg: cfg, newClient: func(ctx context.Context, c config.Vertex) (*genai.Client, error) {
		return genai.NewClient(ctx, &genai.ClientConfig{Backend: genai.BackendVertexAI, Project: c.Project, Location: c.Location})
	}}
}

func (v *Vertex) Model() string { return v.cfg.Model }

func (v *Vertex) get(ctx context.Context) (*genai.Client, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.client != nil {
		return v.client, nil
	}
	c, err := v.newClient(ctx, v.cfg)
	if err != nil {
		return nil, err
	}
	v.client = c
	return c, nil
}

// request は Extract / ExtractStream が共通で使う生成リクエスト。
func (v *Vertex) request(in Input) ([]*genai.Content, *genai.GenerateContentConfig) {
	cfg := &genai.GenerateContentConfig{
		SystemInstruction:  genai.NewContentFromText(in.Instruction, genai.RoleUser),
		ResponseMIMEType:   "application/json",
		ResponseJsonSchema: in.Schema,
	}
	lvlStr := in.ThinkingLevel
	if lvlStr == "" {
		lvlStr = v.cfg.ThinkingLevel
	}
	if lvl := thinkingLevel(lvlStr); lvl != "" {
		cfg.ThinkingConfig = &genai.ThinkingConfig{ThinkingLevel: lvl}
	}
	parts := make([]*genai.Part, 0, 2+len(in.ExtraMedia))
	parts = append(parts, genai.NewPartFromBytes(in.Media.Data, in.Media.ContentType))
	for _, m := range in.ExtraMedia {
		parts = append(parts, genai.NewPartFromBytes(m.Data, m.ContentType))
	}
	parts = append(parts, genai.NewPartFromText(in.Prompt))
	contents := []*genai.Content{genai.NewContentFromParts(parts, genai.RoleUser)}
	return contents, cfg
}

// Extract は素材を inline で渡し、出力を JSON スキーマ（response_json_schema）で縛って 1 回生成する。
// 動画はフレームを切り出さずそのまま渡す（ADR-0004）。
func (v *Vertex) Extract(ctx context.Context, in Input) (*Output, error) {
	client, err := v.get(ctx)
	if err != nil {
		return nil, permanent("Vertex AI のクライアントを作れません。認証情報（GOOGLE_APPLICATION_CREDENTIALS）とプロジェクトの設定を確認してください", err)
	}
	contents, cfg := v.request(in)
	resp, err := client.Models.GenerateContent(ctx, v.cfg.Model, contents, cfg)
	if err != nil {
		return nil, classify(err)
	}
	if len(resp.Candidates) == 0 {
		return nil, noCandidates(resp)
	}
	if fr := resp.Candidates[0].FinishReason; fr != "" && fr != genai.FinishReasonStop {
		return nil, transient(fmt.Sprintf("Vertex AI の生成が途中で終了しました（%s）", fr), nil)
	}
	out := &Output{Text: resp.Text()}
	if u := resp.UsageMetadata; u != nil {
		out.Usage = Usage{InputTokens: int64(u.PromptTokenCount), OutputTokens: int64(u.CandidatesTokenCount)}
	}
	return out, nil
}

// ExtractStream は Extract と同じ入力で、出力を逐次受け取りながら生成する。届くたびに、これまでの全文を onText へ渡す。
func (v *Vertex) ExtractStream(ctx context.Context, in Input, onText func(text string)) (*Output, error) {
	client, err := v.get(ctx)
	if err != nil {
		return nil, permanent("Vertex AI のクライアントを作れません。認証情報（GOOGLE_APPLICATION_CREDENTIALS）とプロジェクトの設定を確認してください", err)
	}
	contents, cfg := v.request(in)
	var (
		text         strings.Builder
		usage        Usage
		finish       genai.FinishReason
		gotCandidate bool
		last         *genai.GenerateContentResponse
	)
	for resp, err := range client.Models.GenerateContentStream(ctx, v.cfg.Model, contents, cfg) {
		if err != nil {
			return nil, classify(err)
		}
		last = resp
		if len(resp.Candidates) > 0 {
			gotCandidate = true
			if fr := resp.Candidates[0].FinishReason; fr != "" {
				finish = fr
			}
		}
		if t := resp.Text(); t != "" {
			text.WriteString(t)
			if onText != nil {
				onText(text.String())
			}
		}
		if u := resp.UsageMetadata; u != nil {
			usage = Usage{InputTokens: int64(u.PromptTokenCount), OutputTokens: int64(u.CandidatesTokenCount)}
		}
	}
	if !gotCandidate {
		if last == nil {
			return nil, transient("Vertex AI の応答がありません", nil)
		}
		return nil, noCandidates(last)
	}
	if finish != "" && finish != genai.FinishReasonStop {
		return nil, transient(fmt.Sprintf("Vertex AI の生成が途中で終了しました（%s）", finish), nil)
	}
	return &Output{Text: text.String(), Usage: usage}, nil
}

func noCandidates(resp *genai.GenerateContentResponse) error {
	if pf := resp.PromptFeedback; pf != nil && pf.BlockReason != "" {
		return permanent(fmt.Sprintf("Vertex AI が入力をブロックしました（%s）", pf.BlockReason), nil)
	}
	return transient("Vertex AI の応答に候補がありません", nil)
}

func thinkingLevel(s string) genai.ThinkingLevel {
	switch s {
	case "minimal":
		return genai.ThinkingLevelMinimal
	case "low":
		return genai.ThinkingLevelLow
	case "medium":
		return genai.ThinkingLevelMedium
	case "high":
		return genai.ThinkingLevelHigh
	case "xhigh":
		return genai.ThinkingLevelXhigh
	}
	return ""
}

// classify は Vertex AI のエラーを、再試行してよいもの（一時的）とそうでないものに分け、画面向けの理由を付ける。
func classify(err error) error {
	if errors.Is(err, context.Canceled) {
		return err
	}
	var api genai.APIError
	if !errors.As(err, &api) {
		var ne net.Error
		if errors.Is(err, context.DeadlineExceeded) || errors.As(err, &ne) {
			return transient("Vertex AI への接続がタイムアウトしました", err)
		}
		return transient("Vertex AI の呼び出しに失敗しました", err)
	}
	msg := truncate(api.Message, 300)
	switch {
	case api.Code == 400:
		return permanent("Vertex AI が入力を受け付けませんでした（素材の形式、動画の長さ・入力トークン上限 1,048,576 の超過、response schema の形などの可能性）: "+msg, err)
	case api.Code == 401 || api.Code == 403:
		return permanent("Vertex AI の認証・権限エラーです。サービスアカウントのロール（Vertex AI User）とプロジェクトの設定を確認してください", err)
	case api.Code == 404:
		return permanent("Vertex AI のモデルが見つかりません。VERTEX_MODEL と VERTEX_LOCATION を確認してください", err)
	case api.Code == 429:
		return transient("Vertex AI のクォータ超過（429）です。時間をおいて再試行してください", err)
	case api.Code >= 500:
		return transient(fmt.Sprintf("Vertex AI が一時的なエラーを返しました（%d）", api.Code), err)
	}
	return permanent(fmt.Sprintf("Vertex AI がエラーを返しました（%d）: %s", api.Code, msg), err)
}

func truncate(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > n {
		return string(r[:n]) + "…"
	}
	return string(r)
}
