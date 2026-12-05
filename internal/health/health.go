// Package health は管理画面のヘルス（API 死活・DB・R2・k3s 上の Pod / Deployment）を、画面を開くたびにオンデマンドで取得する。
// 定期実行や履歴の保存はしない。取得結果は短い時間（Options.TTL）だけ共有し、画面の再表示で外部への問い合わせが増えないようにする。
package health

import (
	"context"
	"sync"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/service"
)

// 各項目の status。unconfigured / unavailable は「取得できる状態ではない」ことを表し、正常・異常のどちらでもない。
const (
	StatusOK           = "ok"
	StatusError        = "error"
	StatusUnconfigured = "unconfigured" // 設定が無い（R2 の接続情報が未設定など）
	StatusUnavailable  = "unavailable"  // 取得手段が無い（クラスタ外で動いていて Kubernetes API に届かないなど）
)

// Check は 1 項目の結果。ResponseMs は計測できた項目だけ入る。Error は画面に出してよい短い失敗理由。
type Check struct {
	Status     string    `json:"status"`
	ResponseMs *int64    `json:"responseMs,omitempty"`
	CheckedAt  time.Time `json:"checkedAt"`
	Error      string    `json:"error,omitempty"`
}

// K8sCheck は実行基盤（mh-api namespace）の結果。Status は Deployment の状態から決める。
type K8sCheck struct {
	Check
	Namespace   string       `json:"namespace"`
	Deployments []Deployment `json:"deployments"`
	Pods        []Pod        `json:"pods"`
}

// Report は GET /api/admin/health の応答。
type Report struct {
	API Check    `json:"api"`
	DB  Check    `json:"db"`
	R2  Check    `json:"r2"`
	K8s K8sCheck `json:"k8s"`
}

// DBChecker は自身の DB 接続可否（service.Data が満たす）。
type DBChecker interface {
	Health(ctx context.Context) service.HealthResult
}

// Options は取得の動作。
type Options struct {
	TTL     time.Duration // 結果を使い回す時間
	Timeout time.Duration // 1 項目あたりの取得の打ち切り時間
	Now     func() time.Time
}

// Service は 4 項目を並行して取得し、結果を TTL の間キャッシュする。R2 / K8s は設定・環境が無ければ nil にする。
type Service struct {
	DB        DBChecker
	API       *APIProbe
	R2        BucketChecker // nil なら R2 は「未設定」
	K8s       ClusterReader // nil なら実行基盤は「未接続」（クラスタ外）
	Namespace string
	Opts      Options

	mu      sync.Mutex
	cached  Report
	expires time.Time
}

// Get はキャッシュが有効ならそれを、なければ全項目を取得して返す。取得中の同時リクエストは待たせて 1 回にまとめる。
func (s *Service) Get(ctx context.Context) Report {
	s.mu.Lock()
	defer s.mu.Unlock()
	if now := s.now(); now.Before(s.expires) {
		return s.cached
	}
	// リクエストの取り消しでキャッシュが半端な結果にならないよう、取得は呼び出し元の ctx から切り離す（打ち切りは項目ごとの Timeout）
	r := s.collect(context.WithoutCancel(ctx))
	s.cached, s.expires = r, s.now().Add(s.Opts.TTL)
	return r
}

func (s *Service) now() time.Time {
	if s.Opts.Now != nil {
		return s.Opts.Now()
	}
	return time.Now()
}

func (s *Service) collect(ctx context.Context) Report {
	var r Report
	var wg sync.WaitGroup
	run := func(f func()) {
		wg.Add(1)
		go func() { defer wg.Done(); f() }()
	}
	run(func() { r.API = s.checkAPI(ctx) })
	run(func() { r.DB = s.checkDB(ctx) })
	run(func() { r.R2 = s.checkR2(ctx) })
	run(func() { r.K8s = s.checkK8s(ctx) })
	wg.Wait()
	return r
}

func (s *Service) timeout() time.Duration {
	if s.Opts.Timeout > 0 {
		return s.Opts.Timeout
	}
	return 5 * time.Second
}

func (s *Service) checkDB(ctx context.Context) Check {
	h := s.DB.Health(ctx)
	c := Check{Status: h.Status, CheckedAt: h.CheckedAt, Error: h.Error}
	if h.Status == StatusOK {
		c.ResponseMs = &h.ResponseMs
	}
	return c
}

// measure は f の所要時間（ミリ秒）を返す。
func (s *Service) measure(f func() error) (int64, error) {
	start := s.now()
	err := f()
	return s.now().Sub(start).Milliseconds(), err
}
