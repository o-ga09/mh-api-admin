package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/model"
)

const (
	// eventPollInterval は SSE がジョブ行を読み直す間隔。ワーカーの保存間隔（既定 300ms）に合わせる。
	eventPollInterval = 400 * time.Millisecond
	// eventHeartbeat はプロキシ・ロードバランサに接続を切られないよう、変化が無いときに送るコメント行の間隔。
	eventHeartbeat = 15 * time.Second
	// eventMaxDuration は 1 回の接続の最長。超えたら閉じる（クライアントは再接続するか、ポーリングへ戻る）。
	eventMaxDuration = 10 * time.Minute
)

type candidateEventDTO struct {
	Fields map[string]any `json:"fields"`
	Closed bool           `json:"closed"`
	Sec    *float64       `json:"sec"`
	BBox   *[4]int        `json:"bbox"`
}

type jobEventDTO struct {
	Status        string              `json:"status"`
	Attempts      int                 `json:"attempts"`
	ProgressSec   *float64            `json:"progressSec"`
	Candidates    []candidateEventDTO `json:"candidates"`
	Total         int                 `json:"total"`
	FailureReason *string             `json:"failureReason"`
}

func toJobEventDTO(s *extract.Snapshot) jobEventDTO {
	d := jobEventDTO{Status: s.Status, Attempts: s.Attempts, ProgressSec: s.ProgressSec, Total: s.Total, FailureReason: s.FailureReason, Candidates: make([]candidateEventDTO, 0, len(s.Candidates))}
	for _, c := range s.Candidates {
		d.Candidates = append(d.Candidates, candidateEventDTO{Fields: c.Fields, Closed: c.Closed, Sec: c.Sec, BBox: c.BBox})
	}
	return d
}

// eventName は状態に対応する SSE のイベント名。done / failed は最後のイベントで、送ったら接続を閉じる。
func eventName(status string) (name string, final bool) {
	switch status {
	case model.JobExtracted:
		return "done", true
	case model.JobFailed:
		return "failed", true
	}
	return "progress", false
}

// StreamExtractionJob は抽出ジョブの途中状態を SSE（text/event-stream）で流す。
// 変化があるたびに、その時点の全状態（確定した項目・動画内の位置）を 1 イベントで送る。差分ではなく全状態なので、再接続しても最初の 1 件で追いつく。
// 状態が extracted / failed になったら最後のイベント（done / failed）を送って閉じる。登録した候補自体は GET /staging?jobId= が正。
func (s *Server) StreamExtractionJob(c *echo.Context) error {
	var p IDParam
	if err := bind(c, &p); err != nil {
		return err
	}
	ctx := c.Request().Context()
	snap, err := s.Extract.Snapshot(ctx, p.ID)
	if err != nil {
		return err
	}

	w := c.Response()
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	rc := http.NewResponseController(w)

	interval := s.EventInterval
	if interval <= 0 {
		interval = eventPollInterval
	}
	deadline := time.NewTimer(eventMaxDuration)
	defer deadline.Stop()
	tick := time.NewTicker(interval)
	defer tick.Stop()
	lastWrite := time.Now()
	var lastKey string
	for {
		key := snapshotKey(snap)
		name, final := eventName(snap.Status)
		if key != lastKey {
			if err := writeEvent(w, rc, name, toJobEventDTO(snap)); err != nil {
				return nil // クライアントが切断した
			}
			lastKey, lastWrite = key, time.Now()
		}
		if final {
			return nil
		}
		select {
		case <-ctx.Done():
			return nil
		case <-deadline.C:
			return nil
		case <-tick.C:
		}
		if snap, err = s.Extract.Snapshot(ctx, p.ID); err != nil {
			if ctx.Err() != nil {
				return nil
			}
			return writeErrorEvent(w, rc) // 応答は始まっているので、HTTP のエラーにはできない
		}
		if time.Since(lastWrite) >= eventHeartbeat {
			if _, err := fmt.Fprint(w, ": keep-alive\n\n"); err != nil || rc.Flush() != nil {
				return nil
			}
			lastWrite = time.Now()
		}
	}
}

func writeEvent(w http.ResponseWriter, rc *http.ResponseController, name string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", name, b); err != nil {
		return err
	}
	return rc.Flush()
}

// writeErrorEvent はストリームの途中で読み取りに失敗したときに、error イベントを 1 つ送って閉じる（内部の詳細は返さない）。
func writeErrorEvent(w http.ResponseWriter, rc *http.ResponseController) error {
	_ = writeEvent(w, rc, "error", map[string]string{"message": "進捗を取得できませんでした"})
	return nil
}

// snapshotKey は状態が変わったかを調べる印。ワーカーは途中状態を保存するたびに progress_at を進めるので、それで十分。
func snapshotKey(s *extract.Snapshot) string {
	at := ""
	if s.ProgressAt != nil {
		at = s.ProgressAt.UTC().Format(time.RFC3339Nano)
	}
	return fmt.Sprintf("%s|%d|%s|%d", s.Status, s.Attempts, at, s.Total)
}
