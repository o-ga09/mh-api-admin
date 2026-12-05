// 管理画面 API: GET / PUT / DELETE /api/admin/data/[type]/[id]
// ハンドラの実体は internal/httpapi。ここでは共通のミドルウェア（リクエスト ID・復旧・ログ・認証）を Handle で適用するだけ。
package route

import (
	"net/http"

	"github.com/o-ga09/mh-api-admin/internal/app"
)

var (
	admin      = app.Admin()
	getData    = admin.Handle(admin.GetData, "type", "id")
	updateData = admin.Handle(admin.UpdateData, "type", "id")
	deleteData = admin.Handle(admin.DeleteData, "type", "id")
)

func GET(w http.ResponseWriter, r *http.Request) { getData(w, r) }

func PUT(w http.ResponseWriter, r *http.Request) { updateData(w, r) }

func DELETE(w http.ResponseWriter, r *http.Request) { deleteData(w, r) }
