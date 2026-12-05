package extract

import (
	"context"
	"sync"
)

// Fake はテスト・ローカル確認用の Extractor。Vertex AI を呼ばず、Respond が返した出力（または Failure など）を返す。
// 呼び出しは Calls に記録する。
type Fake struct {
	ModelID string
	// Respond が nil なら、候補 0 件の出力を返す。
	Respond func(ctx context.Context, in Input) (*Output, error)

	mu    sync.Mutex
	Calls []Input
}

func (f *Fake) Model() string {
	if f.ModelID == "" {
		return "gemini-4-hydrogen"
	}
	return f.ModelID
}

func (f *Fake) Extract(ctx context.Context, in Input) (*Output, error) {
	f.mu.Lock()
	f.Calls = append(f.Calls, in)
	f.mu.Unlock()
	if f.Respond == nil {
		return &Output{Text: `{"candidates":[]}`}, nil
	}
	return f.Respond(ctx, in)
}

// ExtractStream は Extract の出力を 16 バイトずつ（UTF-8 の境界で）onText へ渡す。ストリーミングのテスト用。
func (f *Fake) ExtractStream(ctx context.Context, in Input, onText func(text string)) (*Output, error) {
	out, err := f.Extract(ctx, in)
	if err != nil || onText == nil {
		return out, err
	}
	rs := []rune(out.Text)
	for i := 1; i <= len(rs); i += 4 {
		onText(string(rs[:min(i, len(rs))]))
	}
	onText(out.Text)
	return out, nil
}

// CallCount は呼び出し回数。
func (f *Fake) CallCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.Calls)
}

// FakeFetcher は Objects のキー → 本体を返す Fetcher。上限を超えれば ErrTooLarge。
type FakeFetcher struct {
	Objects map[string][]byte
	Err     error
}

func (f *FakeFetcher) Fetch(_ context.Context, key string, max int64) ([]byte, error) {
	if f.Err != nil {
		return nil, f.Err
	}
	b, ok := f.Objects[key]
	if !ok {
		return nil, ErrNotFound
	}
	if int64(len(b)) > max {
		return nil, ErrTooLarge
	}
	return b, nil
}
