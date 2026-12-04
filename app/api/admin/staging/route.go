// 管理画面 API: GET /api/admin/staging、POST /api/admin/staging
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin         = app.Admin()
	listStaging   = admin.Handle(admin.ListStaging)
	createStaging = admin.Handle(admin.CreateStaging)
)

func GET(w http.ResponseWriter, r *http.Request)  { listStaging(w, r) }
func POST(w http.ResponseWriter, r *http.Request) { createStaging(w, r) }
