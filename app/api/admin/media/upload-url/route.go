// 管理画面 API: POST /api/admin/media/upload-url
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin          = app.Admin()
	issueUploadURL = admin.Handle(admin.IssueUploadURL)
)

func POST(w http.ResponseWriter, r *http.Request) { issueUploadURL(w, r) }
