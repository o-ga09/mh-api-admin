package httpapi_test

import (
	"net/http"

	"context"
	"github.com/o-ga09/mh-api-admin/internal/httpapi"

	"github.com/o-ga09/mh-api-admin/internal/audit"
)

func ctxWith() context.Context {
	return audit.WithActor(context.Background(), audit.Actor{Sub: "sub-owner", Email: "owner@example.com"})
}

// testMux は route.go を使わないテスト用に、本番と同じ Echo v5 のルーター（Server.Handler）を返す。
func testMux(s *httpapi.Server) http.Handler { return s.Handler() }
