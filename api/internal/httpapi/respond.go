package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/o-ga09/mh-api-admin/api/internal/model"
	"github.com/o-ga09/mh-api-admin/api/internal/service"
)

type errorBody struct {
	Error struct {
		Code    string             `json:"code"`
		Message string             `json:"message"`
		Fields  []model.FieldError `json:"fields,omitempty"`
	} `json:"error"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func writeError(w http.ResponseWriter, status int, code, msg string, fields []model.FieldError) {
	var b errorBody
	b.Error.Code, b.Error.Message, b.Error.Fields = code, msg, fields
	writeJSON(w, status, b)
}

// fail はサービス層のエラーを HTTP のエラーへ変換する。想定外のエラーの詳細はログにだけ残す。
func (s *Server) fail(w http.ResponseWriter, r *http.Request, err error) {
	var (
		ve *service.ValidationError
		be *service.BadRequestError
		ae *authError
	)
	switch {
	case errors.As(err, &ve):
		writeError(w, http.StatusUnprocessableEntity, "validation_failed", "入力に誤りがあります", ve.Fields)
	case errors.As(err, &be):
		writeError(w, http.StatusBadRequest, "bad_request", be.Message, nil)
	case errors.Is(err, service.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "not found", nil)
	case errors.Is(err, service.ErrConflict):
		writeError(w, http.StatusConflict, "conflict", err.Error(), nil)
	case errors.As(err, &ae):
		writeError(w, ae.status, ae.code, ae.msg, nil)
	default:
		s.log.Error("request failed", slog.String("method", r.Method), slog.String("path", r.URL.Path), slog.Any("err", err))
		writeError(w, http.StatusInternalServerError, "internal", "internal error", nil)
	}
}
