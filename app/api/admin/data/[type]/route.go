// 管理画面 API: GET / POST /api/admin/data/[type]
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin      = app.Admin()
	listData   = admin.Handle(admin.ListData, "type")
	createData = admin.Handle(admin.CreateData, "type")
)

func GET(w http.ResponseWriter, r *http.Request) { listData(w, r) }

func POST(w http.ResponseWriter, r *http.Request) { createData(w, r) }
