// 管理画面 API: POST /api/admin/extraction/jobs/[id]/retry
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin    = app.Admin()
	retryJob = admin.Handle(admin.RetryExtractionJob, "id")
)

func POST(w http.ResponseWriter, r *http.Request) { retryJob(w, r) }
