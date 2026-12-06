package httpapi_test

import (
	"fmt"
	"strings"
	"testing"
)

// CSV 取り込み → 承認待ち（pending）→ ジョブ単位の一括承認 → 本番に入る、までを実際のルーター越しに通す。
func TestCSVImportAndBatchApprove(t *testing.T) {
	c, _, _ := newClient(t)

	csv := "skill_id,name,description\nS1,攻撃,攻撃力が上がる\nS2,防御,\nS3," + strings.Repeat("あ", 300) + ",\n"
	st, body := c.do("POST", "/api/admin/import/csv", map[string]any{"resource": "skill", "csv": csv})
	expect(t, st, 201, body)
	jobID, _ := body["jobId"].(string)
	if !strings.HasPrefix(jobID, "csv-skill-") || body["total"] != 3.0 || body["submitted"] != 3.0 || body["skipped"] != 0.0 {
		t.Fatalf("import: %v", body)
	}

	// 承認するまで本番には入らない。ジョブで絞って pending が見える
	st, body = c.do("GET", "/api/admin/data/skill", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 0 {
		t.Fatalf("production before approve: %v", body)
	}
	st, body = c.do("GET", "/api/admin/staging?status=pending&jobId="+jobID, nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 3 {
		t.Fatalf("staging: %v", body)
	}

	// 1 回目: 2 件だけ処理（先頭 2 件は成功）
	st, body = c.do("POST", "/api/admin/staging/approve-batch", map[string]any{"jobId": jobID, "limit": 2})
	expect(t, st, 200, body)
	if body["approved"] != 2.0 || body["hasMore"] != true || body["lastId"].(float64) == 0 {
		t.Fatalf("batch 1: %v", body)
	}
	// 2 回目: lastId の続き。長すぎる名前の 1 件は失敗として報告され、pending のまま残る
	st, body = c.do("POST", "/api/admin/staging/approve-batch", map[string]any{"jobId": jobID, "afterId": body["lastId"], "limit": 2})
	expect(t, st, 200, body)
	failed, _ := body["failed"].([]any)
	if body["approved"] != 0.0 || body["hasMore"] != false || body["failedCount"] != 1.0 || len(failed) != 1 {
		t.Fatalf("batch 2: %v", body)
	}
	if f := failed[0].(map[string]any); f["id"].(float64) == 0 || f["message"] == "" {
		t.Fatalf("failure: %v", f)
	}

	st, body = c.do("GET", "/api/admin/data/skill", nil)
	expect(t, st, 200, body)
	if body["total"].(float64) != 2 {
		t.Fatalf("production after approve: %v", body)
	}

	// 同じ CSV をもう一度: 本番にある 2 件は取り込まない
	st, body = c.do("POST", "/api/admin/import/csv", map[string]any{"resource": "skill", "csv": csv})
	expect(t, st, 201, body)
	if body["submitted"] != 1.0 || body["skipped"] != 2.0 {
		t.Fatalf("re-import: %v", body)
	}
}

func TestCSVImportErrors(t *testing.T) {
	c, _, _ := newClient(t)
	long := "skill_id,name\n" + strings.Repeat("S1,a\n", 1)
	tests := []struct {
		name   string
		path   string
		body   any
		status int
		code   string
	}{
		{"csv がない", "/api/admin/import/csv", map[string]any{"resource": "skill"}, 422, "validation_failed"},
		{"resource がない", "/api/admin/import/csv", map[string]any{"csv": long}, 422, "validation_failed"},
		{"未知のデータ種別", "/api/admin/import/csv", map[string]any{"resource": "nope", "csv": long}, 400, ""},
		{"未知の列", "/api/admin/import/csv", map[string]any{"resource": "skill", "csv": "skill_id,name,nope\nS1,a,b\n"}, 422, "validation_failed"},
		{"jobId がない", "/api/admin/staging/approve-batch", map[string]any{}, 422, "validation_failed"},
		{"limit が大きすぎる", "/api/admin/staging/approve-batch", map[string]any{"jobId": "x", "limit": 501}, 422, "validation_failed"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			st, body := c.do("POST", tt.path, tt.body)
			if st != tt.status {
				t.Fatalf("status = %d, want %d (body %v)", st, tt.status, body)
			}
			if tt.code != "" {
				errObj, _ := body["error"].(map[string]any)
				if fmt.Sprint(errObj["code"]) != tt.code {
					t.Errorf("code = %v, want %s", errObj["code"], tt.code)
				}
			}
		})
	}
}
