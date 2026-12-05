// 管理画面 API: GET /api/admin/extraction/jobs/[id]/events（SSE。抽出の途中状態を流す）
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin     = app.Admin()
	streamJob = admin.Handle(admin.StreamExtractionJob, "id")
)

func GET(w http.ResponseWriter, r *http.Request) { streamJob(w, r) }
