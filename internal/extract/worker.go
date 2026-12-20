package extract

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"sync"
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

// Worker は待機中の抽出ジョブを拾って実行する、サーバー内の常駐ワーカー。
//
//   - 同時実行数は Opts.Concurrency。待機中のジョブは Opts.PollInterval ごと、またはジョブの作成・再試行の直後に探す
//   - 1 回の実行は Opts.Timeout で打ち切る。一時的なエラー（Failure.Retryable）は Opts.RetryBackoff を倍々に空けて
//     Opts.MaxAttempts 回まで再試行し、尽きたら失敗にする。永続的なエラーは再試行しない
//   - 実行中は Opts.HeartbeatEvery ごとに生存を記録する。プロセスが落ちて Opts.StaleAfter 以上途絶えた抽出中のジョブは、
//     待機に戻して再開する（起動時だけでなく常に探す。再起動中に古い Pod が動いていても二重実行しない）
//   - 終了（Run の ctx のキャンセル）では新しいジョブを拾わず、実行中のジョブを Opts.ShutdownGrace だけ待つ。
//     間に合わなければ中断して待機に戻す（再実行される）
type Worker struct {
	Svc     *Service // ジョブの保存と、Extractor / Fetcher（Svc のものを使う）
	Staging *staging.Service
	Opts    config.Extract
	Log     *slog.Logger

	sleep func(ctx context.Context, d time.Duration) error // テスト用
}

func (w *Worker) now() time.Time { return w.Svc.clock() }

func (w *Worker) wait(ctx context.Context, d time.Duration) error {
	if w.sleep != nil {
		return w.sleep(ctx, d)
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// Run はワーカーを動かし、ctx がキャンセルされて実行中のジョブが片付く（または待機に戻る）まで戻らない。
func (w *Worker) Run(ctx context.Context) {
	// ジョブの実行は、終了の猶予の間は生かしたいので、Run の ctx とは別の ctx で動かす。
	jobsCtx, cancelJobs := context.WithCancel(context.WithoutCancel(ctx))
	defer cancelJobs()

	conc := max(w.Opts.Concurrency, 1)
	sem := make(chan struct{}, conc)
	var wg sync.WaitGroup

	tick := time.NewTicker(max(w.Opts.PollInterval, time.Millisecond))
	defer tick.Stop()
	for {
		w.recoverStale(ctx)
		w.fill(ctx, jobsCtx, sem, &wg)
		select {
		case <-ctx.Done():
			w.drain(&wg, cancelJobs)
			return
		case <-tick.C:
		case <-w.Svc.wake:
		}
	}
}

// drain は実行中のジョブの完了を ShutdownGrace だけ待ち、間に合わなければ中断させて、待機に戻し終えるのを待つ。
func (w *Worker) drain(wg *sync.WaitGroup, cancelJobs context.CancelFunc) {
	done := make(chan struct{})
	go func() { wg.Wait(); close(done) }()
	select {
	case <-done:
		return
	case <-time.After(w.Opts.ShutdownGrace):
	}
	w.Log.Warn("extract: shutdown grace expired; interrupting running jobs")
	cancelJobs()
	<-done
}

func (w *Worker) recoverStale(ctx context.Context) {
	now := w.now()
	n, err := w.Svc.Jobs.RecoverStale(w.Svc.Conns.Write.WithContext(ctx), now.Add(-w.Opts.StaleAfter), now)
	if err != nil && ctx.Err() == nil {
		w.Log.Error("extract: recover stale jobs failed", slog.Any("err", err))
	}
	if n > 0 {
		w.Log.Warn("extract: requeued jobs whose worker disappeared", slog.Int64("jobs", n))
	}
}

// fill は空いている枠の数だけ、待機中のジョブを取って実行を始める。
func (w *Worker) fill(ctx, jobsCtx context.Context, sem chan struct{}, wg *sync.WaitGroup) {
	free := cap(sem) - len(sem)
	if free <= 0 || ctx.Err() != nil {
		return
	}
	wdb := w.Svc.Conns.Write.WithContext(ctx)
	ids, err := w.Svc.Jobs.QueuedIDs(wdb, free)
	if err != nil {
		if ctx.Err() == nil {
			w.Log.Error("extract: list queued jobs failed", slog.Any("err", err))
		}
		return
	}
	for _, id := range ids {
		ok, err := w.Svc.Jobs.Claim(wdb, id, w.now())
		if err != nil {
			w.Log.Error("extract: claim failed", slog.Uint64("job", id), slog.Any("err", err))
			continue
		}
		if !ok {
			continue // 他のワーカーが先に取った
		}
		sem <- struct{}{}
		wg.Add(1)
		go func() {
			defer func() { <-sem; wg.Done() }()
			w.runJob(jobsCtx, id)
		}()
	}
}

// RunOnce は待機中のジョブを 1 件だけ同期で実行する（テスト・手動確認用）。実行したら true。
func (w *Worker) RunOnce(ctx context.Context) (bool, error) {
	wdb := w.Svc.Conns.Write.WithContext(ctx)
	ids, err := w.Svc.Jobs.QueuedIDs(wdb, 1)
	if err != nil || len(ids) == 0 {
		return false, err
	}
	ok, err := w.Svc.Jobs.Claim(wdb, ids[0], w.now())
	if err != nil || !ok {
		return false, err
	}
	w.runJob(ctx, ids[0])
	return true, nil
}

var errLostLease = errors.New("job is no longer owned by this worker")

// runJob は取得済み（extracting）のジョブを最後まで実行し、抽出済み・失敗・待機への差し戻しのいずれかにする。
func (w *Worker) runJob(ctx context.Context, id uint64) {
	log := w.Log.With(slog.Uint64("job", id))
	wdb := w.Svc.Conns.Write
	job, err := w.Svc.Jobs.Get(wdb.WithContext(ctx), id)
	if err != nil {
		log.Error("extract: load job failed", slog.Any("err", err))
		return
	}

	jobCtx, cancelJob := context.WithCancel(ctx)
	w.Svc.registerCancel(id, cancelJob)
	defer func() {
		w.Svc.unregisterCancel(id)
		cancelJob()
	}()

	stopBeat := w.heartbeat(jobCtx, id)
	defer stopBeat()

	var (
		out     *runResult
		failure *Failure
	)
	for attempt := 1; ; attempt++ {
		out, failure = w.attempt(jobCtx, job)
		if failure == nil || jobCtx.Err() != nil || !failure.Retryable || attempt >= max(w.Opts.MaxAttempts, 1) {
			break
		}
		log.Warn("extract: attempt failed; will retry", slog.Int("attempt", attempt), slog.Any("err", failure))
		if err := w.wait(jobCtx, w.Opts.RetryBackoff<<(attempt-1)); err != nil {
			break
		}
	}

	// 操作者による中止（親 ctx は生きているが jobCtx だけキャンセルされた）は、
	// Service.Cancel 側で既に DB を failed に確定しているため、再キューせず途中結果を捨てる。
	if ctx.Err() == nil && jobCtx.Err() != nil {
		log.Info("extract: job cancelled by operator")
		return
	}

	// 終了に巻き込まれたときは、失敗にせず待機に戻す（次の起動で再実行される）。
	bg, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	switch {
	case failure == nil:
		return // 抽出済みにした
	case errors.Is(failure.Err, errLostLease):
		log.Warn("extract: job was taken over by another worker; dropping the result")
	case ctx.Err() != nil:
		log.Warn("extract: interrupted; requeueing", slog.Any("err", failure))
		if err := w.Svc.Jobs.Requeue(wdb.WithContext(bg), id, w.now()); err != nil {
			log.Error("extract: requeue failed", slog.Any("err", err))
		}
	default:
		log.Error("extract: job failed", slog.Any("err", failure))
		var in, outTok *int64
		if out != nil {
			in, outTok = &out.usage.InputTokens, &out.usage.OutputTokens
		}
		if err := w.Svc.Jobs.Fail(wdb.WithContext(bg), id, failure.Reason, in, outTok, w.now()); err != nil {
			log.Error("extract: mark failed failed", slog.Any("err", err))
		}
	}
}

// heartbeat は実行中のジョブの生存を記録し続ける。戻り値で止める。
func (w *Worker) heartbeat(ctx context.Context, id uint64) (stop func()) {
	hctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		t := time.NewTicker(max(w.Opts.HeartbeatEvery, time.Millisecond))
		defer t.Stop()
		for {
			select {
			case <-hctx.Done():
				return
			case <-t.C:
				if err := w.Svc.Jobs.Heartbeat(w.Svc.Conns.Write.WithContext(hctx), id, w.now()); err != nil && hctx.Err() == nil {
					w.Log.Warn("extract: heartbeat failed", slog.Uint64("job", id), slog.Any("err", err))
				}
			}
		}
	}()
	return func() { cancel(); <-done }
}

type runResult struct {
	usage Usage
}

// extract は Extractor を呼ぶ。StreamExtractor なら、出力を受け取るたびに確定した項目をジョブへ保存する
// （登録フォームがそれを読んで欄を埋める）。再試行の前の途中状態は、呼び出しの前に消す。
func (w *Worker) extract(ctx context.Context, jobID uint64, in Input) (*Output, error) {
	se, ok := w.Svc.Extractor.(StreamExtractor)
	if !ok {
		return w.Svc.Extractor.Extract(ctx, in)
	}
	save := w.progressSaver(ctx, jobID)
	save("", true)
	out, err := se.ExtractStream(ctx, in, func(text string) { save(text, false) })
	if err == nil {
		save(out.Text, true)
	}
	return out, err
}

// progressSaver は途中の出力から確定した項目を読み、Opts.ProgressEvery 以上の間隔を空けてジョブへ保存する関数を返す。
// force なら間隔を無視する。前回と同じ内容は書かない。保存の失敗は抽出を止めずにログだけ残す。
func (w *Worker) progressSaver(ctx context.Context, jobID uint64) func(text string, force bool) {
	var (
		last     time.Time
		lastJSON string
	)
	return func(text string, force bool) {
		now := w.now()
		if !force && w.Opts.ProgressEvery > 0 && now.Sub(last) < w.Opts.ProgressEvery {
			return
		}
		cands := ParsePartial(text)
		partial := ""
		if len(cands) > 0 {
			b, err := json.Marshal(cands)
			if err != nil {
				return
			}
			partial = string(b)
		}
		sec := LastSec(cands)
		if partial == lastJSON && !force {
			return
		}
		lastJSON = partial
		last = now
		if err := w.Svc.Jobs.Progress(w.Svc.Conns.Write.WithContext(ctx), jobID, sec, partial, now); err != nil && ctx.Err() == nil {
			w.Log.Warn("extract: save progress failed", slog.Uint64("job", jobID), slog.Any("err", err))
		}
	}
}

// attempt は 1 回の抽出（素材の取得 → Vertex AI → 検証 → 候補の登録とジョブの完了）。成功なら failure は nil。
func (w *Worker) attempt(ctx context.Context, job *model.ExtractionJob) (*runResult, *Failure) {
	res, ok := model.Lookup(job.Resource)
	if !ok {
		return nil, permanent("未知のデータ種別です（"+job.Resource+"）", nil)
	}
	ctx, cancel := context.WithTimeout(ctx, w.Opts.Timeout)
	defer cancel()

	asset, err := w.Svc.Media.Get(w.Svc.Conns.Write.WithContext(ctx), job.MediaID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, permanent("素材のメタデータが見つかりません", err)
		}
		return nil, transient("素材のメタデータを読めませんでした", err)
	}
	data, err := w.Svc.Fetcher.Fetch(ctx, asset.ObjectKey, w.Opts.MaxInputBytes)
	switch {
	case errors.Is(err, ErrTooLarge):
		return nil, permanent(fmt.Sprintf("素材が大きすぎます（Vertex AI へ inline で渡せるのは %d バイトまで）", w.Opts.MaxInputBytes), err)
	case errors.Is(err, ErrNotFound):
		return nil, permanent("素材が R2 にありません（アップロードが完了していない可能性があります）", err)
	case err != nil:
		return nil, transient("R2 から素材を取得できませんでした", err)
	}

	var note string
	if job.Note != nil {
		note = *job.Note
	}
	req := Input{
		Instruction: Instruction(res) + BBoxInstruction, Prompt: Prompt(res, note), Schema: WithBBox(SchemaFor(res)),
		Media: Media{Kind: asset.Kind, ContentType: asset.ContentType, Data: data},
	}
	if asset.Kind == model.MediaVideo {
		req.Instruction += TimestampInstruction
		req.Schema = WithTimestamp(req.Schema)
	}
	o, err := w.extract(ctx, job.ID, req)
	if err != nil {
		var f *Failure
		if errors.As(err, &f) {
			return nil, f
		}
		return nil, transient("抽出に失敗しました", err)
	}
	result := &runResult{usage: o.Usage}

	cands, err := Parse(o.Text)
	if err != nil {
		return result, transient("モデルの出力を読み取れませんでした（出力スキーマに合いません）", err)
	}
	if len(cands) == 0 {
		return result, permanent("素材から "+res.Label+" のデータを読み取れませんでした（候補 0 件）。素材やデータ種別を確認してください", nil)
	}

	items := make([]*model.StagingItem, 0, len(cands))
	jobID := strconv.FormatUint(job.ID, 10)
	for _, c := range cands {
		b, err := marshalCandidate(c)
		if err != nil {
			return result, permanent("候補を JSON にできませんでした", err)
		}
		mid := job.MediaID
		items = append(items, &model.StagingItem{JobID: jobID, MediaID: &mid, Resource: job.Resource, Operation: model.OpCreate, Extracted: b})
	}
	in, outTok := o.Usage.InputTokens, o.Usage.OutputTokens
	err = w.Staging.SubmitBatch(ctx, items, func(tx *gorm.DB) error {
		ok, err := w.Svc.Jobs.Complete(tx, job.ID, len(items), &in, &outTok, w.now())
		if err != nil {
			return err
		}
		if !ok {
			return errLostLease // ロールバックして、候補を登録しない
		}
		return nil
	})
	switch {
	case errors.Is(err, errLostLease):
		return result, &Failure{Reason: "job taken over", Err: errLostLease}
	case err != nil:
		return result, transient("候補を登録できませんでした", err)
	}
	return result, nil
}
