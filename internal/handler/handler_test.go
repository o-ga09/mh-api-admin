package handler_test

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/handler"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

func serve(t *testing.T, a *handler.Adapter, fn echo.HandlerFunc, req *http.Request, params ...string) *httptest.ResponseRecorder {
	t.Helper()
	// 標準の ServeMux が PathValue を設定する（Next.js の route.go と同じ r.PathValue 経由）
	mux := http.NewServeMux()
	mux.HandleFunc("/items/{type}/{id}", a.Handle(fn, params...))
	mux.HandleFunc("/q", a.Handle(fn, params...))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec
}

type query struct {
	Page    int        `query:"page" validate:"gte=0"`
	Size    int        `query:"size" validate:"lte=100"`
	Op      string     `query:"op" validate:"omitempty,oneof=a b"`
	Deleted bool       `query:"deleted"`
	From    *time.Time `query:"from" format:"date-time"`
}

type pathAndBody struct {
	Type string `param:"type"`
	ID   uint64 `param:"id" validate:"gt=0"`
	Name string `json:"name" validate:"required,max=5"`
}

func TestBindsPathParamsBodyAndValidates(t *testing.T) {
	a := handler.New(quiet)
	var got pathAndBody
	fn := func(c *echo.Context) error {
		got = pathAndBody{}
		if err := c.Bind(&got); err != nil {
			return err
		}
		if err := c.Validate(&got); err != nil {
			return err
		}
		return c.NoContent(204)
	}
	post := func(path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", path, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		return serve(t, a, fn, r, "type", "id")
	}
	if rec := post("/items/monster/7", `{"name":"abc"}`); rec.Code != 204 || got.Type != "monster" || got.ID != 7 || got.Name != "abc" {
		t.Fatalf("status=%d got=%+v", rec.Code, got)
	}
	rec := post("/items/monster/7", `{"name":"toolong"}`)
	if rec.Code != 422 || !strings.Contains(rec.Body.String(), `"field":"name"`) {
		t.Fatalf("validation: %d %s", rec.Code, rec.Body)
	}
	if rec := post("/items/monster/0", `{"name":"a"}`); rec.Code != 422 || !strings.Contains(rec.Body.String(), `"field":"id"`) {
		t.Fatalf("id: %d %s", rec.Code, rec.Body)
	}
	if rec := post("/items/monster/abc", `{"name":"a"}`); rec.Code != 400 {
		t.Fatalf("non-numeric id: %d %s", rec.Code, rec.Body)
	}
	if rec := post("/items/monster/7", `{not json`); rec.Code != 400 || !strings.Contains(rec.Body.String(), `"code":"bad_request"`) {
		t.Fatalf("bad json: %d %s", rec.Code, rec.Body)
	}
}

func TestBindsQuery(t *testing.T) {
	a := handler.New(quiet)
	var q query
	fn := func(c *echo.Context) error {
		q = query{}
		if err := c.Bind(&q); err != nil {
			return err
		}
		if err := c.Validate(&q); err != nil {
			return err
		}
		return c.NoContent(204)
	}
	get := func(qs string) *httptest.ResponseRecorder {
		return serve(t, a, fn, httptest.NewRequest("GET", "/q?"+qs, nil))
	}
	if rec := get("page=2&size=10&op=a&deleted=true&from=2026-01-02T03:04:05Z"); rec.Code != 204 || q.Page != 2 || q.Op != "a" || !q.Deleted || q.From == nil || q.From.Year() != 2026 {
		t.Fatalf("status=%d q=%+v", rec.Code, q)
	}
	for _, qs := range []string{"page=x", "deleted=maybe", "from=yesterday"} {
		if rec := get(qs); rec.Code != 400 {
			t.Errorf("%s: status = %d body=%s", qs, rec.Code, rec.Body)
		}
	}
	for _, qs := range []string{"page=-1", "size=101", "op=c"} {
		if rec := get(qs); rec.Code != 422 {
			t.Errorf("%s: status = %d body=%s", qs, rec.Code, rec.Body)
		}
	}
}

func TestErrorHandlerMapsErrors(t *testing.T) {
	cases := []struct {
		err    error
		status int
		code   string
	}{
		{service.ErrNotFound, 404, "not_found"},
		{service.ErrConflict, 409, "conflict"},
		{&service.BadRequestError{Message: "x"}, 400, "bad_request"},
		{&service.ValidationError{Fields: []model.FieldError{{Field: "f", Message: "m"}}}, 422, "validation_failed"},
		{&handler.StatusError{Status: 401, Code: "unauthorized", Message: "x"}, 401, "unauthorized"},
		{echo.ErrBadRequest, 400, "bad_request"},
		{errors.New("db exploded: password=hunter2"), 500, "internal"},
	}
	for _, c := range cases {
		a := handler.New(quiet)
		rec := serve(t, a, func(*echo.Context) error { return c.err }, httptest.NewRequest("GET", "/q", nil))
		if rec.Code != c.status || !strings.Contains(rec.Body.String(), `"code":"`+c.code+`"`) {
			t.Errorf("%v: status=%d body=%s", c.err, rec.Code, rec.Body)
		}
		if strings.Contains(rec.Body.String(), "hunter2") {
			t.Error("500 must not leak the error detail")
		}
	}
}

func TestFailReturnsErrorWithoutMiddleware(t *testing.T) {
	rec := httptest.NewRecorder()
	handler.New(quiet).Fail(errors.New("boom")).ServeHTTP(rec, httptest.NewRequest("GET", "/q", nil))
	if rec.Code != 500 || strings.Contains(rec.Body.String(), "boom") {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body)
	}
}

func TestBodyWithoutJSONContentTypeIsRejected(t *testing.T) {
	a := handler.New(quiet)
	fn := func(c *echo.Context) error {
		var v struct {
			Name string `json:"name"`
		}
		return c.Bind(&v)
	}
	r := httptest.NewRequest("POST", "/q", strings.NewReader(`{"name":"x"}`))
	rec := serve(t, a, fn, r)
	t.Logf("no content-type -> %d %s", rec.Code, rec.Body)
	if rec.Code != 415 {
		t.Fatalf("status = %d", rec.Code)
	}
}
