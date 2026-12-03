// 管理画面 API: POST /api/admin/staging/[id]/approve
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin          = app.Admin()
	approveStaging = admin.Handle(admin.ApproveStaging, "id")
)

func POST(w http.ResponseWriter, r *http.Request) { approveStaging(w, r) }
