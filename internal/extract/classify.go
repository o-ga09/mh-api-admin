package extract

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

const (
	// MaxClassifyFrames は種別自動判定で受け付ける代表フレームの最大枚数。
	MaxClassifyFrames = 3
	// MaxClassifyFrameBytes は 1 フレームあたりの最大サイズ（デコード後）。
	MaxClassifyFrameBytes = 300 << 10
	// MaxClassifyTotalBytes は全フレーム合計の最大サイズ（デコード後）。
	MaxClassifyTotalBytes = 700 << 10
	classifyTimeout       = 30 * time.Second
)

// Frame は種別自動判定に渡す軽量な画像（動画の代表フレームまたは縮小画像）。
type Frame struct {
	ContentType string
	Data        []byte
}

// Classification は種別自動判定の結果。
type Classification struct {
	Resource   string
	Confidence string
	Reason     string
}

// ClassifySchema は全 15 テーブルの種別判定用の出力 JSON スキーマを返す。
func ClassifySchema() map[string]any {
	resources := model.Resources()
	names := make([]string, 0, len(resources))
	for _, r := range resources {
		names = append(names, r.Name)
	}
	return map[string]any{
		"type": "object",
		"properties": map[string]any{
			"resource": map[string]any{
				"type":        "string",
				"enum":        names,
				"description": "この素材に写っている主なモンスターハンターのデータ種別",
			},
			"confidence": map[string]any{
				"type":        "string",
				"enum":        []string{"high", "medium", "low"},
				"description": "判定の確信度",
			},
			"reason": map[string]any{
				"type":        "string",
				"description": "その種別と判定した短い理由（日本語・60文字以内）",
			},
		},
		"required":             []string{"resource", "confidence", "reason"},
		"additionalProperties": false,
	}
}

// ClassifyInstruction は種別自動判定のシステム指示。
func ClassifyInstruction() string {
	return "あなたはゲーム「モンスターハンター」のデータベース管理画面の補助担当です。" +
		"渡されたゲームのスクリーンショットまたは動画の代表フレームを見て、最も当てはまるデータ種別（テーブル）を 1 つ選んでください。\n" +
		"- 必ず指定の enum に含まれる resource 名を 1 つ返す\n" +
		"- 防具の装備詳細（防御力・各属性耐性・部位）が中心なら armor、武器（攻撃力・会心率・斬れ味・レア度）なら weapon、モンスター図鑑や個体紹介なら monster、スキル一覧・効果なら skill、アイテム一覧なら item を優先する\n" +
		"- 出力は指定の JSON スキーマに従う"
}

// ClassifyPrompt は種別一覧を添えた判定プロンプト。
func ClassifyPrompt(filename string) string {
	var b strings.Builder
	b.WriteString("この画像・動画フレームに写っている情報に最も近いデータ種別を選んでください。候補:\n")
	for _, r := range model.Resources() {
		fields := make([]string, 0, min(len(r.Fields), 4))
		for _, f := range r.Fields {
			if len(fields) >= 4 {
				break
			}
			fields = append(fields, f.Label)
		}
		b.WriteString(fmt.Sprintf("- %s: %s（主な項目: %s）\n", r.Name, r.Label, strings.Join(fields, "・")))
	}
	if fn := strings.TrimSpace(filename); fn != "" {
		b.WriteString("\n参考ファイル名: " + truncate(fn, 120) + "\n")
	}
	return b.String()
}

// ParseClassification はモデルの種別判定出力（JSON）を検証して読む。
func ParseClassification(text string) (*Classification, error) {
	var out struct {
		Resource   string `json:"resource"`
		Confidence string `json:"confidence"`
		Reason     string `json:"reason"`
	}
	if err := json.Unmarshal([]byte(text), &out); err != nil {
		return nil, fmt.Errorf("classification output is not valid JSON: %w", err)
	}
	if _, ok := model.Lookup(out.Resource); !ok {
		return nil, fmt.Errorf("unknown classified resource: %q", out.Resource)
	}
	switch out.Confidence {
	case "high", "medium", "low":
	default:
		out.Confidence = "medium"
	}
	return &Classification{
		Resource:   out.Resource,
		Confidence: out.Confidence,
		Reason:     truncate(out.Reason, 200),
	}, nil
}

// Classify は代表フレーム（1〜3 枚）から最も当てはまるデータ種別を高速に判定する。
// R2 には依存せず、Extractor（Vertex AI）のみを使用する。
func (s *Service) Classify(ctx context.Context, frames []Frame, filename string) (*Classification, error) {
	if s.Extractor == nil {
		return nil, service.ErrUnavailable
	}
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	if len(frames) == 0 || len(frames) > MaxClassifyFrames {
		return nil, invalid("frames", fmt.Sprintf("代表フレームは 1〜%d 枚で指定してください", MaxClassifyFrames))
	}
	var total int
	for i, f := range frames {
		if !supportedImage[f.ContentType] {
			return nil, invalid(fmt.Sprintf("frames[%d].contentType", i), "PNG・JPEG・WebP の画像を指定してください")
		}
		if len(f.Data) == 0 || len(f.Data) > MaxClassifyFrameBytes {
			return nil, invalid(fmt.Sprintf("frames[%d].data", i), fmt.Sprintf("1 枚あたり %d バイト以内で指定してください", MaxClassifyFrameBytes))
		}
		total += len(f.Data)
	}
	if total > MaxClassifyTotalBytes {
		return nil, invalid("frames", fmt.Sprintf("フレームの合計サイズは %d バイト以内にしてください", MaxClassifyTotalBytes))
	}

	extra := make([]Media, 0, len(frames)-1)
	for _, f := range frames[1:] {
		extra = append(extra, Media{Kind: model.MediaImage, ContentType: f.ContentType, Data: f.Data})
	}
	cctx, cancel := context.WithTimeout(ctx, classifyTimeout)
	defer cancel()

	out, err := s.Extractor.Extract(cctx, Input{
		Instruction:   ClassifyInstruction(),
		Prompt:        ClassifyPrompt(filename),
		Schema:        ClassifySchema(),
		Media:         Media{Kind: model.MediaImage, ContentType: frames[0].ContentType, Data: frames[0].Data},
		ExtraMedia:    extra,
		ThinkingLevel: "minimal",
	})
	if err != nil {
		var f *Failure
		if errors.As(err, &f) {
			return nil, &service.BadRequestError{Message: f.Reason}
		}
		return nil, err
	}
	res, err := ParseClassification(out.Text)
	if err != nil {
		return nil, &service.BadRequestError{Message: "種別を自動判定できませんでした。手動で種別を選択してください"}
	}
	return res, nil
}
