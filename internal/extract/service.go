package extract

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"sync"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

// 24 時間の窓（1 日あたりの上限）。
const dailyWindow = 24 * time.Hour

const maxNoteRunes = 500

// maxRuns は 1 つのジョブを実行できる回数（再試行ボタンを含む）。同じジョブの再試行は 1 件として数えるので、
// 再試行の繰り返しで費用が膨らまないよう、回数に上限を置く。
const maxRuns = 5

// CancelledReason は操作者の中止 API でジョブを停止したときの failure_reason。
const CancelledReason = "操作者により中止されました"

// Vertex AI（gemini-4-hydrogen）が対応する画像の形式。素材の API は gif も受け付けるが、抽出はできない。
var supportedImage = map[string]bool{"image/png": true, "image/jpeg": true, "image/webp": true}

type cancelRegistry struct {
	mu      sync.Mutex
	running map[uint64]context.CancelFunc
}

// Service は抽出ジョブの作成・参照・再試行（HTTP から呼ぶ側）。実行はワーカー（Worker）が行う。
type Service struct {
	Conns   *db.Conns
	Jobs    repository.Jobs
	Media   repository.Media
	Staging repository.Staging

	// Extractor が nil（Vertex AI 未設定）または Fetcher が nil（R2 未設定）なら、作成・再試行は ErrUnavailable。
	Extractor Extractor
	Fetcher   Fetcher

	DailyLimit    int
	MaxInputBytes int64

	now     func() time.Time
	wake    chan struct{}
	cancels *cancelRegistry
}

// NewService は時計と起床チャネルを初期化した Service を返す。
func NewService(s Service) *Service {
	s.wake = make(chan struct{}, 1)
	s.cancels = &cancelRegistry{running: map[uint64]context.CancelFunc{}}
	return &s
}

func (s *Service) registerCancel(id uint64, fn context.CancelFunc) {
	if s.cancels == nil {
		return
	}
	s.cancels.mu.Lock()
	s.cancels.running[id] = fn
	s.cancels.mu.Unlock()
}

func (s *Service) unregisterCancel(id uint64) {
	if s.cancels == nil {
		return
	}
	s.cancels.mu.Lock()
	delete(s.cancels.running, id)
	s.cancels.mu.Unlock()
}

func (s *Service) cancelRunning(id uint64) {
	if s.cancels == nil {
		return
	}
	s.cancels.mu.Lock()
	fn := s.cancels.running[id]
	s.cancels.mu.Unlock()
	if fn != nil {
		fn()
	}
}

// SetClock はテスト用に時刻を差し替える。
func (s *Service) SetClock(now func() time.Time) { s.now = now }

func (s *Service) clock() time.Time {
	if s.now != nil {
		return s.now().UTC()
	}
	return time.Now().UTC()
}

// Available は抽出ジョブを作れる設定か。
func (s *Service) Available() bool { return s.Extractor != nil && s.Fetcher != nil }

// Wake はワーカーに待機中のジョブを今すぐ探させる。
func (s *Service) Wake() <-chan struct{} { return s.wake }

func (s *Service) notify() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// JobView はジョブと、画面に必要な付随情報。
type JobView struct {
	Job    model.ExtractionJob
	Media  *model.MediaAsset // 素材。無ければ nil
	Status string            // 画面向けの状態（承認・却下の結果を導出したもの）
	// 候補（ステージング）の状態別の件数
	Pending, Registered, Rejected int
}

type CreateInput struct {
	MediaID  uint64
	Resource string
	Note     string
}

// Create は抽出ジョブを待機状態で作る。Vertex AI・R2 が未設定なら ErrUnavailable、上限なら ErrRateLimited。
func (s *Service) Create(ctx context.Context, in CreateInput) (*JobView, error) {
	if !s.Available() {
		return nil, service.ErrUnavailable
	}
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return nil, service.ErrNoActor
	}
	if _, ok := model.Lookup(in.Resource); !ok {
		return nil, invalid("resource", "未知のデータ種別です")
	}
	if utf8.RuneCountInString(in.Note) > maxNoteRunes {
		return nil, invalid("note", "500 文字以内で入力してください")
	}
	wdb := s.Conns.Write.WithContext(ctx)
	asset, err := s.Media.Get(wdb, in.MediaID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, invalid("mediaId", "存在しない素材です")
	}
	if err != nil {
		return nil, err
	}
	if err := s.checkMedia(asset); err != nil {
		return nil, err
	}
	if err := s.checkDailyLimit(wdb); err != nil {
		return nil, err
	}
	job := &model.ExtractionJob{
		MediaID: asset.ID, Resource: in.Resource, Model: s.Extractor.Model(), CreatedByEmail: actor.Email, CreatedAt: s.clock(),
	}
	if in.Note != "" {
		job.Note = &in.Note
	}
	if err := s.Jobs.Create(wdb, job); err != nil {
		return nil, err
	}
	s.notify()
	return s.view(wdb, job)
}

// checkMedia は Vertex AI に渡せない素材を、ジョブを作る前に断る。
func (s *Service) checkMedia(a *model.MediaAsset) error {
	if a.Kind == model.MediaImage && !supportedImage[a.ContentType] {
		return invalid("mediaId", "この画像形式（"+a.ContentType+"）は Vertex AI で扱えません。PNG・JPEG・WebP を使ってください")
	}
	if s.MaxInputBytes > 0 && a.SizeBytes > s.MaxInputBytes {
		return invalid("mediaId", fmt.Sprintf("素材が大きすぎます（%d バイト。抽出できるのは %d バイトまで）", a.SizeBytes, s.MaxInputBytes))
	}
	return nil
}

func (s *Service) checkDailyLimit(db *gorm.DB) error {
	if s.DailyLimit <= 0 {
		return nil
	}
	n, err := s.Jobs.CountSince(db, s.clock().Add(-dailyWindow))
	if err != nil {
		return err
	}
	if n >= int64(s.DailyLimit) {
		return fmt.Errorf("%w: 24 時間あたりの抽出ジョブの上限（%d 件）に達しました。時間をおいて再実行してください", service.ErrRateLimited, s.DailyLimit)
	}
	return nil
}

type ListQuery struct {
	Status   string // 画面向けの状態（uploaded / extracting / extracted / failed / registered / rejected）。抽出済み以降は候補の状態から導いた値
	Resource string
	MediaID  uint64
	Page     int
	PageSize int
}

// maxDerivedScan は導出した状態で絞るときに走査するジョブの最大数（新しい順）。
const maxDerivedScan = 2000

// List は新しい順に返す。uploaded / extracting / failed は DB の状態で絞る。
// extracted / registered / rejected は、候補（ステージング）の状態から導いた状態で絞る（ジョブの数は少ない前提で、
// 新しい順に最大 maxDerivedScan 件を走査し、ページの切り出しもメモリ上で行う）。
func (s *Service) List(ctx context.Context, q ListQuery) (*service.Page[JobView], error) {
	if q.Resource != "" {
		if _, ok := model.Lookup(q.Resource); !ok {
			return nil, &service.BadRequestError{Message: "unknown resource"}
		}
	}
	derived := false
	switch q.Status {
	case "", model.JobUploaded, model.JobExtracting, model.JobFailed:
	case model.JobExtracted, model.JobRegistered, model.JobRejected:
		derived = true
	default:
		return nil, &service.BadRequestError{Message: "invalid status"}
	}
	rdb := s.Conns.Read.WithContext(ctx)
	pg := normalizePage(q.Page, q.PageSize)
	if !derived {
		rows, total, err := s.Jobs.List(rdb, repository.JobQuery{Status: q.Status, Resource: q.Resource, MediaID: q.MediaID, Page: pg.Page, PageSize: pg.PageSize})
		if err != nil {
			return nil, err
		}
		views, err := s.views(rdb, rows)
		if err != nil {
			return nil, err
		}
		return &service.Page[JobView]{Items: views, Total: total, Page: pg.Page, PageSize: pg.PageSize}, nil
	}
	var match []JobView
	for page := 1; page*repository.MaxPageSize <= maxDerivedScan; page++ {
		rows, _, err := s.Jobs.List(rdb, repository.JobQuery{Status: model.JobExtracted, Resource: q.Resource, MediaID: q.MediaID, Page: page, PageSize: repository.MaxPageSize})
		if err != nil {
			return nil, err
		}
		views, err := s.views(rdb, rows)
		if err != nil {
			return nil, err
		}
		for _, v := range views {
			if v.Status == q.Status {
				match = append(match, v)
			}
		}
		if len(rows) < repository.MaxPageSize {
			break
		}
	}
	from := min((pg.Page-1)*pg.PageSize, len(match))
	to := min(from+pg.PageSize, len(match))
	return &service.Page[JobView]{Items: match[from:to], Total: int64(len(match)), Page: pg.Page, PageSize: pg.PageSize}, nil
}

func (s *Service) Get(ctx context.Context, id uint64) (*JobView, error) {
	rdb := s.Conns.Read.WithContext(ctx)
	job, err := s.Jobs.Get(rdb, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, service.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return s.view(rdb, job)
}

// Retry は失敗したジョブを待機に戻す。失敗以外・実行回数の上限（maxRuns）超えは ErrConflict。
// 1 日あたりの上限は、24 時間以内に作成・実行していないジョブを戻すときだけ作成と同じに数える。
func (s *Service) Retry(ctx context.Context, id uint64) (*JobView, error) {
	if !s.Available() {
		return nil, service.ErrUnavailable
	}
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	var out *model.ExtractionJob
	err := s.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		job, err := s.Jobs.GetForUpdate(tx, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return service.ErrNotFound
		}
		if err != nil {
			return err
		}
		if job.Status != model.JobFailed {
			return fmt.Errorf("%w: status is %s（再試行できるのは失敗したジョブだけです）", service.ErrConflict, job.Status)
		}
		if job.Attempts >= maxRuns {
			return fmt.Errorf("%w: このジョブは %d 回実行しました（上限）。素材やデータ種別を見直して、新しいジョブを作ってください", service.ErrConflict, job.Attempts)
		}
		// 24 時間以内に作成・実行したジョブは、すでに上限の件数に入っている（同じジョブの再試行は 1 件）。窓の外のジョブを戻すときは新規と同じに数える。
		since := s.clock().Add(-dailyWindow)
		counted := job.CreatedAt.After(since) || (job.StartedAt != nil && job.StartedAt.After(since))
		if !counted {
			if err := s.checkDailyLimit(tx); err != nil {
				return err
			}
		}
		if ok, err := s.Jobs.Retry(tx, id, s.clock()); err != nil || !ok {
			if err == nil {
				err = service.ErrConflict
			}
			return err
		}
		out, err = s.Jobs.Get(tx, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.notify()
	return s.view(s.Conns.Write.WithContext(ctx), out)
}

// Cancel は待機中または抽出中のジョブを中止する（途中候補は破棄し、status=failed にする）。
// 既に完了・失敗済みのジョブは ErrConflict。
func (s *Service) Cancel(ctx context.Context, id uint64) (*JobView, error) {
	if _, ok := audit.ActorFrom(ctx); !ok {
		return nil, service.ErrNoActor
	}
	var out *model.ExtractionJob
	err := s.Conns.Write.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		job, err := s.Jobs.GetForUpdate(tx, id)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return service.ErrNotFound
		}
		if err != nil {
			return err
		}
		if job.Status != model.JobUploaded && job.Status != model.JobExtracting {
			return fmt.Errorf("%w: status is %s（中止できるのは待機中・抽出中のジョブだけです）", service.ErrConflict, job.Status)
		}
		ok, err := s.Jobs.Cancel(tx, id, CancelledReason, s.clock())
		if err != nil {
			return err
		}
		if !ok {
			return service.ErrConflict
		}
		out, err = s.Jobs.Get(tx, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.cancelRunning(id)
	return s.view(s.Conns.Write.WithContext(ctx), out)
}

func (s *Service) view(db *gorm.DB, job *model.ExtractionJob) (*JobView, error) {
	vs, err := s.views(db, []model.ExtractionJob{*job})
	if err != nil {
		return nil, err
	}
	return &vs[0], nil
}

// views は素材とステージングの件数をまとめて引いて、ジョブごとの JobView にする。
func (s *Service) views(db *gorm.DB, jobs []model.ExtractionJob) ([]JobView, error) {
	mids := make([]uint64, 0, len(jobs))
	jids := make([]string, 0, len(jobs))
	for _, j := range jobs {
		mids = append(mids, j.MediaID)
		jids = append(jids, strconv.FormatUint(j.ID, 10))
	}
	assets, err := s.Media.GetMany(db, mids)
	if err != nil {
		return nil, err
	}
	counts, err := s.Staging.CountsByJob(db, jids)
	if err != nil {
		return nil, err
	}
	out := make([]JobView, 0, len(jobs))
	for i, j := range jobs {
		v := JobView{Job: j}
		if a, ok := assets[j.MediaID]; ok {
			v.Media = &a
		}
		c := counts[jids[i]]
		v.Pending, v.Registered, v.Rejected = c[model.StagingPending], c[model.StagingRegistered], c[model.StagingRejected]
		v.Status = derive(j.Status, v.Pending, v.Registered, v.Rejected)
		out = append(out, v)
	}
	return out, nil
}

// derive は保存された状態と候補の件数から、画面向けの状態を決める。
// 抽出済みのジョブは、候補が全件レビュー済みになったら、1 件以上を反映していれば registered、全件却下なら rejected。
func derive(status string, pending, registered, rejected int) string {
	if status != model.JobExtracted || pending > 0 {
		return status
	}
	switch {
	case registered > 0:
		return model.JobRegistered
	case rejected > 0:
		return model.JobRejected
	}
	return status
}

func normalizePage(page, size int) service.Page[struct{}] {
	if page < 1 {
		page = 1
	}
	if size < 1 {
		size = repository.DefaultPageSize
	}
	if size > repository.MaxPageSize {
		size = repository.MaxPageSize
	}
	return service.Page[struct{}]{Page: page, PageSize: size}
}

func invalid(field, msg string) *service.ValidationError {
	return &service.ValidationError{Fields: []model.FieldError{{Field: field, Message: msg}}}
}

// Snapshot は進行中のジョブの今の状態（途中状態を含む）。登録フォームへ逐次反映する SSE が使う。
type Snapshot struct {
	Status        string // 保存された状態（uploaded / extracting / extracted / failed）
	Attempts      int
	FailureReason *string
	ProgressSec   *float64
	ProgressAt    *time.Time
	Candidates    []PartialCandidate // 確定済みの項目。抽出が終わると空（候補はステージングが正）
	Total         int                // 登録した候補の数（完了後）
}

// Snapshot は id のジョブの今の状態を返す。見つからなければ ErrNotFound。
func (s *Service) Snapshot(ctx context.Context, id uint64) (*Snapshot, error) {
	job, err := s.Jobs.Get(s.Conns.Read.WithContext(ctx), id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, service.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	snap := &Snapshot{
		Status: job.Status, Attempts: job.Attempts, FailureReason: job.FailureReason,
		ProgressSec: job.ProgressSec, ProgressAt: job.ProgressAt, Total: job.Candidates, Candidates: []PartialCandidate{},
	}
	if job.PartialResult != nil && job.Status == model.JobExtracting {
		if err := json.Unmarshal([]byte(*job.PartialResult), &snap.Candidates); err != nil {
			return nil, fmt.Errorf("decode partial result of job %d: %w", id, err)
		}
	}
	return snap, nil
}
