// Package extract は画像・動画から Vertex AI（Gemini）でデータ候補を抽出する（ADR-0004）。
//
// 抽出ジョブは DB の extraction_job 行で表し、サーバー内のワーカー（Worker）が待機中のジョブを拾って、
// R2 から素材を取得し、Extractor（Vertex AI）へ渡して、結果を検証してステージングへ登録する。
// Vertex AI の呼び出しは Extractor インターフェースの向こうにあり、テストはフェイク（Fake）で行う。
package extract

import (
	"context"
	"errors"
	"fmt"
)

// Media は Extractor へ渡す素材。Data は inline で渡すバイト列（サイズ上限は config.Extract.MaxInputBytes）。
type Media struct {
	Kind        string // image / video
	ContentType string
	Data        []byte
}

// Input は 1 回の抽出の入力。Schema は出力の JSON スキーマ（JSON Schema の部分集合。SchemaFor が作る）。
// ExtraMedia は複数フレームを同時に渡す場合（種別自動判定など）に使う。
// ThinkingLevel が空でないときは、クライアント既定の思考レベルを上書きする。
type Input struct {
	Instruction   string
	Prompt        string
	Schema        map[string]any
	Media         Media
	ExtraMedia    []Media
	ThinkingLevel string
}

// Usage は使用量（費用の目安）。取れなければ 0。
type Usage struct {
	InputTokens  int64
	OutputTokens int64
}

// Output はモデルの出力。Text は Schema に従う JSON のはずだが、信用せず Parse で検証する。
type Output struct {
	Text  string
	Usage Usage
}

// Extractor は素材から JSON を得る。Vertex AI の実装は Vertex、テスト用は Fake。
type Extractor interface {
	Extract(ctx context.Context, in Input) (*Output, error)
	// Model は使用するモデル ID（ジョブに記録する）。
	Model() string
}

// StreamExtractor は出力を逐次受け取れる Extractor。onText には、これまでに届いた出力の全文（累積）を渡す。
// ワーカーは StreamExtractor なら途中状態（確定した項目）をジョブに保存し、登録フォームへ逐次反映できるようにする。
type StreamExtractor interface {
	Extractor
	ExtractStream(ctx context.Context, in Input, onText func(text string)) (*Output, error)
}

// Fetcher は素材の実体（R2 のオブジェクト）を取得する。max バイトを超えるときは ErrTooLarge を返す。
type Fetcher interface {
	Fetch(ctx context.Context, key string, max int64) ([]byte, error)
}

// ErrTooLarge は素材が上限を超えている。
var ErrTooLarge = errors.New("object is too large")

// Failure は抽出の失敗。Reason は画面に出す理由（日本語）で、ジョブの failure_reason に保存する。
// Retryable のものだけ、同じ実行の中で間隔を空けて再試行する（一時的なエラー）。
type Failure struct {
	Reason    string
	Retryable bool
	Err       error // ログ用の原因（Reason には出さない）
}

func (f *Failure) Error() string {
	if f.Err != nil {
		return fmt.Sprintf("%s: %v", f.Reason, f.Err)
	}
	return f.Reason
}

func (f *Failure) Unwrap() error { return f.Err }

func permanent(reason string, err error) *Failure { return &Failure{Reason: reason, Err: err} }
func transient(reason string, err error) *Failure {
	return &Failure{Reason: reason, Retryable: true, Err: err}
}

// ErrNotFound は素材の実体が R2 に無い（アップロードされていない）。
var ErrNotFound = errors.New("object not found")
