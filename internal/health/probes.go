package health

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"

	"github.com/aws/smithy-go"
)

// APIProbe は MH-API の死活確認（GET <URL>。2xx なら正常）。
type APIProbe struct {
	URL    string
	Client *http.Client // nil なら http.DefaultClient
}

func (p *APIProbe) get(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.URL, nil)
	if err != nil {
		return err
	}
	c := p.Client
	if c == nil {
		c = http.DefaultClient
	}
	resp, err := c.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode < 200 || resp.StatusCode > 299 {
		return statusError(resp.StatusCode)
	}
	return nil
}

type statusError int

func (e statusError) Error() string { return fmt.Sprintf("HTTP %d", int(e)) }

func (s *Service) checkAPI(ctx context.Context) Check {
	ctx, cancel := context.WithTimeout(ctx, s.timeout())
	defer cancel()
	checkedAt := s.now().UTC()
	ms, err := s.measure(func() error { return s.API.get(ctx) })
	if err != nil {
		return Check{Status: StatusError, CheckedAt: checkedAt, Error: reason(err)}
	}
	return Check{Status: StatusOK, ResponseMs: &ms, CheckedAt: checkedAt}
}

// BucketChecker は R2 のバケットに届くか（S3 互換の HeadBucket）。
type BucketChecker interface {
	HeadBucket(ctx context.Context) error
}

func (s *Service) checkR2(ctx context.Context) Check {
	checkedAt := s.now().UTC()
	if s.R2 == nil {
		return Check{Status: StatusUnconfigured, CheckedAt: checkedAt, Error: "R2 の接続情報（R2_ACCOUNT_ID など）が未設定です"}
	}
	ctx, cancel := context.WithTimeout(ctx, s.timeout())
	defer cancel()
	ms, err := s.measure(func() error { return s.R2.HeadBucket(ctx) })
	if err != nil {
		return Check{Status: StatusError, CheckedAt: checkedAt, Error: reason(err)}
	}
	return Check{Status: StatusOK, ResponseMs: &ms, CheckedAt: checkedAt}
}

// reason は失敗理由を画面に出せる短い文にする。URL・認証情報・内部ホスト名が含まれうる元のエラー文は出さない。
func reason(err error) string {
	var se statusError
	var api smithy.APIError
	var ne net.Error
	switch {
	case errors.As(err, &se):
		return se.Error()
	case errors.Is(err, context.DeadlineExceeded):
		return "タイムアウトしました"
	case errors.As(err, &api):
		return "応答エラー: " + api.ErrorCode()
	case errors.As(err, &ne) && ne.Timeout():
		return "タイムアウトしました"
	default:
		return "接続できません"
	}
}
