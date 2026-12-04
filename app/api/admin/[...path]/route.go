// 管理画面 API の唯一の入口: /api/admin/**
// ルーティングは Echo v5（internal/httpapi の Server.Handler）が行う。エンドポイントの一覧は Server.Routes()。
// route.go を 1 つにしているのは、Vercel が route.go ごとに Function を数え、Hobby プランの上限（12）を超えるため。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var handler = app.Admin().Handler()

func serve(w http.ResponseWriter, r *http.Request) { handler.ServeHTTP(w, r) }

func GET(w http.ResponseWriter, r *http.Request) { serve(w, r) }

func POST(w http.ResponseWriter, r *http.Request) { serve(w, r) }

func PUT(w http.ResponseWriter, r *http.Request) { serve(w, r) }

func DELETE(w http.ResponseWriter, r *http.Request) { serve(w, r) }
