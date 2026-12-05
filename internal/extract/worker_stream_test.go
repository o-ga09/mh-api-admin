package extract_test

import (
	"context"
	"strings"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/model"
)

// streamFake は途中の出力を 1 つずつ onText へ渡し、そのたびに Snapshot を記録する。
type streamFake struct {
	extract.Fake
	r      *rig
	jobID  uint64
	chunks []string
	snaps  []*extract.Snapshot
}

func (s *streamFake) ExtractStream(ctx context.Context, in extract.Input, onText func(string)) (*extract.Output, error) {
	s.Calls = append(s.Calls, in)
	for _, c := range s.chunks {
		onText(c)
		snap, err := s.r.svc.Snapshot(ctx, s.jobID)
		if err != nil {
			s.r.t.Error(err)
		}
		s.snaps = append(s.snaps, snap)
	}
	return &extract.Output{Text: s.chunks[len(s.chunks)-1]}, nil
}

func TestWorker_StreamsPartialResultToJob(t *testing.T) {
	r := newRig(t, nil)
	a := r.addMedia(model.MediaVideo, "video/mp4", []byte("mp4"))
	v, err := r.svc.Create(r.ctx, extract.CreateInput{MediaID: a.ID, Resource: "monster"})
	if err != nil {
		t.Fatal(err)
	}
	sf := &streamFake{r: r, jobID: v.Job.ID, chunks: []string{
		`{"candidates":[{"monster_id":"m1","name":"リオ`,
		`{"candidates":[{"monster_id":"m1","name":"リオレウス","timestampSec":1.5},{"monster_id":"m2"`,
		`{"candidates":[{"monster_id":"m1","name":"リオレウス","timestampSec":1.5},{"monster_id":"m2","name":"リオレイア","timestampSec":4.25}]}`,
	}}
	r.svc.Extractor = sf

	r.runOnce()

	// 1 つ目: name は閉じていないので monster_id だけ
	if got := sf.snaps[0]; got.Status != model.JobExtracting || len(got.Candidates) != 1 || len(got.Candidates[0].Fields) != 1 || got.ProgressSec != nil {
		t.Errorf("snap 0: %+v", got)
	}
	// 2 つ目: 1 件目が確定（位置 1.5 秒）、2 件目は途中
	got := sf.snaps[1]
	if len(got.Candidates) != 2 || !got.Candidates[0].Closed || got.Candidates[1].Closed || got.ProgressSec == nil || *got.ProgressSec != 1.5 {
		t.Errorf("snap 1: %+v", got)
	}
	if got := sf.snaps[2]; len(got.Candidates) != 2 || *got.ProgressSec != 4.25 {
		t.Errorf("snap 2: %+v", got)
	}
	// 動画では、各候補の位置を出力させるスキーマ・指示が渡る
	call := sf.Calls[0]
	items := call.Schema["properties"].(map[string]any)["candidates"].(map[string]any)["items"].(map[string]any)["properties"].(map[string]any)
	if _, ok := items[extract.TimestampField]; !ok {
		t.Error("video schema lacks timestampSec")
	}
	// 完了後は途中状態が消え、候補はステージングにある（位置のキーは候補に残らない）
	done, err := r.svc.Snapshot(r.ctx, v.Job.ID)
	if err != nil || done.Status != model.JobExtracted || len(done.Candidates) != 0 || done.Total != 2 {
		t.Errorf("done: %+v %v", done, err)
	}
	for _, it := range r.stagingOf(v.Job.ID) {
		if string(it.Extracted) == "" || strings.Contains(string(it.Extracted), extract.TimestampField) {
			t.Errorf("staging extracted: %s", it.Extracted)
		}
	}
}

func TestWorker_ImageSchemaHasNoTimestamp(t *testing.T) {
	r := newRig(t, nil)
	r.fake.Respond = respond(twoMonsters)
	r.newJob("monster")
	r.runOnce()
	items := r.fake.Calls[0].Schema["properties"].(map[string]any)["candidates"].(map[string]any)["items"].(map[string]any)["properties"].(map[string]any)
	if _, ok := items[extract.TimestampField]; ok {
		t.Error("image schema must not have timestampSec")
	}
}
