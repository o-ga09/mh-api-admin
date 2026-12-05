// 管理画面 API: GET / POST /api/admin/extraction/jobs
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin     = app.Admin()
	listJobs  = admin.Handle(admin.ListExtractionJobs)
	createJob = admin.Handle(admin.CreateExtractionJob)
)

func GET(w http.ResponseWriter, r *http.Request) { listJobs(w, r) }

func POST(w http.ResponseWriter, r *http.Request) { createJob(w, r) }
