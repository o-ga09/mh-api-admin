// 管理画面 API: GET /api/admin/media
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin     = app.Admin()
	listMedia = admin.Handle(admin.ListMedia)
)

func GET(w http.ResponseWriter, r *http.Request) { listMedia(w, r) }
