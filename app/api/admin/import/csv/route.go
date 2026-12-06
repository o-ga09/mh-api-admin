// 管理画面 API: POST /api/admin/import/csv
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin     = app.Admin()
	importCSV = admin.Handle(admin.ImportCSV)
)

func POST(w http.ResponseWriter, r *http.Request) { importCSV(w, r) }
