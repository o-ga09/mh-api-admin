// 管理画面 API: PUT /api/admin/staging/[id]/corrected
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin         = app.Admin()
	saveCorrected = admin.Handle(admin.SaveCorrected, "id")
)

func PUT(w http.ResponseWriter, r *http.Request) { saveCorrected(w, r) }
