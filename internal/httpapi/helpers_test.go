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

// testMux は route.go を使わないテスト用に、Routes() の表を標準の ServeMux へ載せる（Next.js のファイルルーティングの代わり）。
func testMux(s *httpapi.Server) http.Handler {
	mux := http.NewServeMux()
	for _, rt := range s.Routes() {
		mux.HandleFunc(rt.Method+" "+httpapi.BasePath+rt.Path, s.Handle(rt.Handler, rt.Params...))
	}
	return mux
}
