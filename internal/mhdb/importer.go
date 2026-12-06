package mhdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

// ErrAlreadyImported は、同じジョブ ID の候補がすでにステージングにあること。
var ErrAlreadyImported = errors.New("job id already imported")

// Importer は変換した候補をステージングへ pending で登録する。本番テーブルは変更しない。
// 本番へ入るのは、管理画面で承認したときだけ（ADR-0004）。
type Importer struct {
	Staging *staging.Service
	Conns   *db.Conns
}

// Report は登録結果の件数。
type Report struct {
	Submitted map[string]int // データ種別 → ステージングに登録した件数
	Existing  map[string]int // データ種別 → 本番に既にあるため取り込まなかった件数
}

// parentOf は、親の行が既にあれば取り込まない種別（ID を持たない関連テーブル）。
var parentOf = map[string]struct{ resource, field string }{
	"armor_skill":         {"armor", "armor_id"},
	"armor_required_item": {"armor", "armor_id"},
}

// Run は records を 1 つのトランザクションでステージングに登録する。
// 本番に同じ ID の行がある候補は取り込まない（上書きしない）。同じ jobID の再実行は拒否する。
func (im *Importer) Run(ctx context.Context, records []Record, jobID string) (*Report, error) {
	if jobID == "" {
		return nil, errors.New("job id is required")
	}
	page, err := im.Staging.List(ctx, repository.StagingQuery{JobID: jobID, PageSize: 1})
	if err != nil {
		return nil, fmt.Errorf("check job id: %w", err)
	}
	if page.Total > 0 {
		return nil, fmt.Errorf("%w: %s", ErrAlreadyImported, jobID)
	}

	rep := &Report{Submitted: map[string]int{}, Existing: map[string]int{}}
	skippedParents := map[string]bool{} // 「データ種別/ID」→ 本番に既にある
	var items []*model.StagingItem
	for _, rec := range records {
		skip, err := im.existing(ctx, rec, skippedParents)
		if err != nil {
			return nil, err
		}
		if skip {
			rep.Existing[rec.Resource]++
			continue
		}
		body, err := json.Marshal(rec.Values)
		if err != nil {
			return nil, fmt.Errorf("encode %s: %w", rec.Resource, err)
		}
		items = append(items, &model.StagingItem{JobID: jobID, Resource: rec.Resource, Operation: model.OpCreate, Extracted: string(body)})
		rep.Submitted[rec.Resource]++
	}
	if len(items) == 0 {
		return rep, nil
	}
	if err := im.Staging.SubmitBatch(ctx, items, nil); err != nil {
		return nil, fmt.Errorf("submit staging items: %w", err)
	}
	return rep, nil
}

// existing は、候補を取り込まない（本番に既にある）かを返す。確認した親の結果は skippedParents に覚える。
func (im *Importer) existing(ctx context.Context, rec Record, skippedParents map[string]bool) (bool, error) {
	res, ok := model.Lookup(rec.Resource)
	if !ok {
		return false, fmt.Errorf("unknown resource %q", rec.Resource)
	}
	if p, ok := parentOf[rec.Resource]; ok {
		parentID, _ := rec.Values[p.field].(string)
		key := p.resource + "/" + parentID
		if found, known := skippedParents[key]; known {
			return found, nil
		}
		found, err := im.exists(ctx, p.resource, p.field, parentID)
		if err != nil {
			return false, err
		}
		skippedParents[key] = found
		return found, nil
	}
	if res.BusinessID == "" {
		return false, nil
	}
	id, _ := rec.Values[res.BusinessID].(string)
	found, err := im.exists(ctx, rec.Resource, res.BusinessID, id)
	if err != nil {
		return false, err
	}
	if found {
		skippedParents[rec.Resource+"/"+id] = true
	}
	return found, nil
}

func (im *Importer) exists(ctx context.Context, resource, field, id string) (bool, error) {
	res, _ := model.Lookup(resource)
	found, err := repository.Records{}.Exists(im.Conns.Read.WithContext(ctx), res, field, id, 0)
	if err != nil {
		return false, fmt.Errorf("check existing %s %s: %w", resource, id, err)
	}
	return found, nil
}
