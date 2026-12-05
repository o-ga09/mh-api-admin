// 管理画面 API: GET /api/admin/media/[id]/url
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin        = app.Admin()
	issueViewURL = admin.Handle(admin.IssueViewURL, "id")
)

func GET(w http.ResponseWriter, r *http.Request) { issueViewURL(w, r) }
