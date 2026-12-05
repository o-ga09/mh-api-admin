package audit_test

import (
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

func TestActorContext(t *testing.T) {
	t.Run("未設定の場合は取得できない", func(t *testing.T) {
		if _, ok := audit.ActorFrom(t.Context()); ok {
			t.Fatal("want false when actor is unset")
		}
	})

	t.Run("Subが空の場合は無効とみなす", func(t *testing.T) {
		ctx := audit.WithActor(t.Context(), audit.Actor{Sub: "", Email: "owner@example.com"})
		if _, ok := audit.ActorFrom(ctx); ok {
			t.Fatal("want false when sub is empty")
		}
	})

	t.Run("Subがある場合は取得できる", func(t *testing.T) {
		want := audit.Actor{Sub: "sub-owner", Email: "owner@example.com"}
		ctx := audit.WithActor(t.Context(), want)
		got, ok := audit.ActorFrom(ctx)
		if !ok || got != want {
			t.Fatalf("ActorFrom = (%+v, %v), want (%+v, true)", got, ok, want)
		}
	})
}

func TestRecorder_Record(t *testing.T) {
	env := testdb.New(t)
	rec := audit.NewRecorder(env.Config.DB.AdminName)
	actor := audit.Actor{Sub: "sub-owner", Email: "owner@example.com"}
	stagingID := uint64(42)

	tests := []struct {
		name      string
		actor     audit.Actor
		table     string
		pk        uint64
		op        string
		stagingID *uint64
		wantErr   bool
	}{
		{name: "正常系: create（手入力）", actor: actor, table: "monster", pk: 1, op: model.OpCreate},
		{name: "正常系: update（ステージング承認経由）", actor: actor, table: "monster", pk: 1, op: model.OpUpdate, stagingID: &stagingID},
		{name: "正常系: delete", actor: actor, table: "item", pk: 9, op: model.OpDelete},
		{name: "異常系: 無効な操作種別", actor: actor, table: "monster", pk: 1, op: "drop", wantErr: true},
		{name: "異常系: 操作種別が空", actor: actor, table: "monster", pk: 1, op: "", wantErr: true},
		{name: "異常系: 操作者Subが空", actor: audit.Actor{Email: "owner@example.com"}, table: "monster", pk: 1, op: model.OpCreate, wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := rec.Record(env.Conns.Write.WithContext(t.Context()), tt.actor, tt.table, tt.pk, tt.op, tt.stagingID)
			if tt.wantErr {
				if err == nil {
					t.Fatal("expected error, got nil")
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
		})
	}

	var rows []model.AuditLog
	if err := env.Conns.Read.Table(env.Config.DB.AdminName + ".audit_log").Order("id ASC").Find(&rows).Error; err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 {
		t.Fatalf("rows = %d, want 3", len(rows))
	}
	if rows[0].Operation != model.OpCreate || rows[0].PrimaryKey != "1" || rows[0].StagingID != nil {
		t.Errorf("row[0] = %+v", rows[0])
	}
	if rows[1].Operation != model.OpUpdate || rows[1].StagingID == nil || *rows[1].StagingID != 42 {
		t.Errorf("row[1] = %+v", rows[1])
	}
	if rows[2].Operation != model.OpDelete || rows[2].Table != "item" || rows[2].PrimaryKey != "9" {
		t.Errorf("row[2] = %+v", rows[2])
	}
}
