// Package middleware は echo.MiddlewareFunc の共通スタック。route.go と cmd/server が同じものを使う。
package middleware

import (
	"log/slog"

	"github.com/labstack/echo/v5"
	echomw "github.com/labstack/echo/v5/middleware"

	"github.com/o-ga09/mh-api-admin/internal/audit"
)

const maxBody = 1 << 20

// Standard は全エンドポイントに適用するスタック。先頭が最も外側。
// リクエスト ID → 復旧 → ログ → 本文サイズ制限 → 認証。
func Standard(log *slog.Logger, auth Authenticator) []echo.MiddlewareFunc {
	return []echo.MiddlewareFunc{
		echomw.RequestID(),
		echomw.Recover(),
		RequestLog(log),
		echomw.BodyLimit(maxBody),
		Authenticate(auth),
	}
}

// RequestLog はリクエストを 1 行記録する。クエリ・ヘッダー・本文は認証情報を含みうるので記録しない。
func RequestLog(log *slog.Logger) echo.MiddlewareFunc {
	return echomw.RequestLoggerWithConfig(echomw.RequestLoggerConfig{
		LogMethod: true, LogURIPath: true, LogStatus: true, LogLatency: true, LogRequestID: true,
		HandleError: true, // エラーを先に HTTPErrorHandler へ渡し、ログのステータスを実際の応答に合わせる
		LogValuesFunc: func(c *echo.Context, v echomw.RequestLoggerValues) error {
			attrs := []any{slog.String("method", v.Method), slog.String("path", v.URIPath), slog.Int("status", v.Status),
				slog.Duration("took", v.Latency), slog.String("request_id", v.RequestID)}
			log.Info("request", attrs...)
			return nil
		},
	})
}

// Authenticate は署名の検証と許可リストの検査を行い、操作者を文脈に入れる。失敗したら 401 / 403 を返す。
func Authenticate(a Authenticator) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			r := c.Request()
			actor, err := a.Authenticate(r)
			if err != nil {
				return err
			}
			c.SetRequest(r.WithContext(audit.WithActor(r.Context(), actor)))
			return next(c)
		}
	}
}
