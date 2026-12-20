package extract

import (
	"context"
	"errors"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

func TestClassifySuccess(t *testing.T) {
	fake := &Fake{
		Respond: func(_ context.Context, in Input) (*Output, error) {
			if in.ThinkingLevel != "minimal" {
				t.Errorf("ThinkingLevel = %q, want minimal", in.ThinkingLevel)
			}
			if len(in.ExtraMedia) != 1 {
				t.Errorf("ExtraMedia len = %d, want 1", len(in.ExtraMedia))
			}
			return &Output{Text: `{"resource":"armor","confidence":"high","reason":"防具の防御力と属性耐性が映っています"}`}, nil
		},
	}
	svc := NewService(Service{Extractor: fake})
	ctx := audit.WithActor(context.Background(), audit.Actor{Sub: "u1", Email: "owner@example.com"})
	got, err := svc.Classify(ctx, []Frame{
		{ContentType: "image/jpeg", Data: []byte("frame-1")},
		{ContentType: "image/jpeg", Data: []byte("frame-2")},
	}, "MH_Wilds_armor.mp4")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got.Resource != "armor" || got.Confidence != "high" || got.Reason == "" {
		t.Fatalf("unexpected result: %+v", got)
	}
}

func TestClassifyValidationAndUnavailable(t *testing.T) {
	ctx := audit.WithActor(context.Background(), audit.Actor{Sub: "u1", Email: "owner@example.com"})

	// Extractor 未設定なら ErrUnavailable
	if _, err := NewService(Service{}).Classify(ctx, []Frame{{ContentType: "image/jpeg", Data: []byte("x")}}, ""); !errors.Is(err, service.ErrUnavailable) {
		t.Fatalf("err = %v, want ErrUnavailable", err)
	}

	svc := NewService(Service{Extractor: &Fake{}})
	// 0 枚はバリデーションエラー
	var ve *service.ValidationError
	if _, err := svc.Classify(ctx, nil, ""); !errors.As(err, &ve) {
		t.Fatalf("err = %v, want ValidationError", err)
	}
	// GIF は不可
	if _, err := svc.Classify(ctx, []Frame{{ContentType: "image/gif", Data: []byte("x")}}, ""); !errors.As(err, &ve) {
		t.Fatalf("err = %v, want ValidationError for gif", err)
	}
	// モデルが未知の resource を返した場合は BadRequestError
	badSvc := NewService(Service{Extractor: &Fake{Respond: func(context.Context, Input) (*Output, error) {
		return &Output{Text: `{"resource":"unknown_table","confidence":"low","reason":"x"}`}, nil
	}}})
	var be *service.BadRequestError
	if _, err := badSvc.Classify(ctx, []Frame{{ContentType: "image/jpeg", Data: []byte("x")}}, ""); !errors.As(err, &be) {
		t.Fatalf("err = %v, want BadRequestError for unknown resource", err)
	}
}
