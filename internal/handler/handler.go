// Package handler は net/http と Echo v5 をつなぐ薄いアダプタ。
//
// URL のルーティングは Echo v5 のルーター（Adapter.Router）が行う。Next.js 側の route.go は 1 つのキャッチオールだけ。
// Echo は次の用途で使う: リクエストの束縛（c.Bind）、検証（c.Validate）、統一エラー応答（HTTPErrorHandler）、
// ミドルウェア（echo.MiddlewareFunc）。サービス層は context.Context と純粋な型だけで呼ぶ。
package handler

import (
	"errors"
	"log/slog"
	"net/http"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

// Adapter は共有の *echo.Echo（Validator・エラー処理を設定済み）と、全ハンドラに適用するミドルウェアを持つ。
type Adapter struct {
	echo *echo.Echo
	mws  []echo.MiddlewareFunc
	log  *slog.Logger
}

// New は Adapter を作る。mws は先頭が最も外側（最初に実行される）。
func New(log *slog.Logger, mws ...echo.MiddlewareFunc) *Adapter {
	e := echo.New()
	e.Logger = log
	e.Validator = Validator{}
	e.HTTPErrorHandler = ErrorHandler(log)
	return &Adapter{echo: e, mws: mws, log: log}
}

// Handle は echo のハンドラを http.HandlerFunc にする。
//
// params は動的セグメントの名前（例: "type", "id"）。ルーターを通さないので、Echo はパスパラメータを知らない。
// r.PathValue(name)（Handle は、ルーターを通さずに単体のハンドラを公開するときの手段。通常は Router を使う）から取り出して echo.Context に渡し、
// c.Param や c.Bind の `param:"..."` タグで読めるようにする。
// ミドルウェアは Echo のルーターを通らないため、e.Use ではなくここで手動で合成する。
func (a *Adapter) Handle(fn echo.HandlerFunc, params ...string) http.HandlerFunc {
	h := fn
	for i := len(a.mws) - 1; i >= 0; i-- {
		h = a.mws[i](h)
	}
	return func(w http.ResponseWriter, r *http.Request) {
		c := a.echo.NewContext(r, w)
		if len(params) > 0 {
			pv := make(echo.PathValues, 0, len(params))
			for _, name := range params {
				pv = append(pv, echo.PathValue{Name: name, Value: r.PathValue(name)})
			}
			c.SetPathValues(pv)
		}
		w.Header().Set("Cache-Control", "no-store")
		if err := h(c); err != nil {
			a.echo.HTTPErrorHandler(c, err)
		}
	}
}

// Route は Router に登録する 1 つのエンドポイント。Path は Echo のパターン（動的セグメントは `:name`）。
type Route struct {
	Method  string
	Path    string
	Handler echo.HandlerFunc
}

// Router は Echo v5 のルーターで routes を振り分ける http.Handler を返す。
// Next.js の route.go を 1 つのキャッチオールにまとめるときに使う（Vercel の Function 数を減らすため）。
// 共通のミドルウェアは e.Use で全ルートに適用する。一致するルートがなければ Echo が 404/405 を返し、統一の JSON エラーに整形する。
func (a *Adapter) Router(routes []Route) http.Handler {
	e := echo.New()
	e.Logger = a.log
	e.Validator = Validator{}
	e.HTTPErrorHandler = ErrorHandler(a.log)
	e.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			c.Response().Header().Set("Cache-Control", "no-store")
			return next(c)
		}
	})
	e.Use(a.mws...)
	for _, r := range routes {
		e.Add(r.Method, r.Path, r.Handler)
	}
	return e
}

// Fail は常に err を返すハンドラ（初期化に失敗したときなど）。ミドルウェアは適用しない。
func (a *Adapter) Fail(err error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c := a.echo.NewContext(r, w)
		a.echo.HTTPErrorHandler(c, err)
	}
}

// StatusError は HTTP ステータスとコードを持つエラー（認証エラーなど）。
type StatusError struct {
	Status  int
	Code    string
	Message string
}

func (e *StatusError) Error() string { return e.Message }

type errorBody struct {
	Error struct {
		Code      string             `json:"code"`
		Message   string             `json:"message"`
		Fields    []model.FieldError `json:"fields,omitempty"`
		RequestID string             `json:"requestId,omitempty"`
	} `json:"error"`
}

// ErrorHandler はハンドラ・ミドルウェアが返したエラーを、統一の JSON エラー応答に整形する。
// 想定外のエラーの詳細はログにだけ残し、応答には出さない。
func ErrorHandler(log *slog.Logger) echo.HTTPErrorHandler {
	return func(c *echo.Context, err error) {
		if resp, _ := echo.UnwrapResponse(c.Response()); resp != nil && resp.Committed {
			return
		}
		var (
			ve *service.ValidationError
			be *service.BadRequestError
			se *StatusError
		)
		status, code, msg := http.StatusInternalServerError, "internal", "internal error"
		var fields []model.FieldError
		switch {
		case errors.As(err, &ve):
			status, code, msg, fields = http.StatusUnprocessableEntity, "validation_failed", "入力に誤りがあります", ve.Fields
		case errors.As(err, &be):
			status, code, msg = http.StatusBadRequest, "bad_request", be.Message
		case errors.Is(err, service.ErrNotFound):
			status, code, msg = http.StatusNotFound, "not_found", "not found"
		case errors.Is(err, service.ErrConflict):
			status, code, msg = http.StatusConflict, "conflict", err.Error()
		case errors.Is(err, service.ErrUnavailable):
			status, code, msg = http.StatusServiceUnavailable, "unavailable", "feature is not configured"
		case errors.As(err, &se):
			status, code, msg = se.Status, se.Code, se.Message
		case echo.StatusCode(err) != 0: // Echo の束縛エラー（不正な JSON・型の不一致など）、本文サイズ超過
			status = echo.StatusCode(err)
			switch status {
			case http.StatusBadRequest:
				code, msg = "bad_request", "invalid request"
			case http.StatusRequestEntityTooLarge:
				code, msg = "payload_too_large", "request body is too large"
			case http.StatusUnsupportedMediaType:
				code, msg = "unsupported_media_type", "Content-Type must be application/json"
			default:
				code, msg = "error", http.StatusText(status)
			}
		}
		rid := c.Response().Header().Get(echo.HeaderXRequestID)
		if status == http.StatusInternalServerError {
			log.Error("request failed", slog.String("method", c.Request().Method), slog.String("path", c.Request().URL.Path),
				slog.String("request_id", rid), slog.Any("err", err))
		}
		var b errorBody
		b.Error.Code, b.Error.Message, b.Error.Fields, b.Error.RequestID = code, msg, fields, rid
		if c.Request().Method == http.MethodHead {
			_ = c.NoContent(status)
			return
		}
		if jerr := c.JSON(status, b); jerr != nil {
			log.Error("failed to write error response", slog.Any("err", jerr))
		}
	}
}
