package health

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/aws/smithy-go"

	"github.com/o-ga09/mh-api-admin/internal/service"
)

type fakeDB struct {
	res   service.HealthResult
	calls atomic.Int32
}

func (f *fakeDB) Health(context.Context) service.HealthResult {
	f.calls.Add(1)
	return f.res
}

type fakeBucket struct{ err error }

func (f fakeBucket) HeadBucket(context.Context) error { return f.err }

type fakeCluster struct {
	deps    []Deployment
	pods    []Pod
	err     error
	waitCtx bool // true なら ctx が切れるまで待つ（打ち切りの確認）
}

func (f fakeCluster) Deployments(ctx context.Context, _ string) ([]Deployment, error) {
	if f.waitCtx {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	return f.deps, f.err
}
func (f fakeCluster) Pods(context.Context, string) ([]Pod, error) { return f.pods, f.err }

func newService(t *testing.T, apiStatus int) (*Service, *fakeDB) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(apiStatus) }))
	t.Cleanup(srv.Close)
	db := &fakeDB{res: service.HealthResult{Status: "ok", ResponseMs: 3, CheckedAt: time.Unix(100, 0).UTC()}}
	return &Service{
		DB:        db,
		API:       &APIProbe{URL: srv.URL, Client: srv.Client()},
		R2:        fakeBucket{},
		K8s:       fakeCluster{deps: []Deployment{{Name: "mh-api", Desired: 2, Ready: 2, Status: StatusOK}}},
		Namespace: "mh-api",
		Opts:      Options{TTL: 30 * time.Second, Timeout: time.Second},
	}, db
}

func TestService_Get_AllHealthy(t *testing.T) {
	s, _ := newService(t, 200)
	r := s.Get(t.Context())
	for name, c := range map[string]Check{"api": r.API, "db": r.DB, "r2": r.R2, "k8s": r.K8s.Check} {
		if c.Status != StatusOK || c.ResponseMs == nil || c.Error != "" {
			t.Errorf("%s = %+v", name, c)
		}
	}
	if len(r.K8s.Deployments) != 1 || r.K8s.Namespace != "mh-api" {
		t.Errorf("k8s = %+v", r.K8s)
	}
}

func TestService_Get_Failures(t *testing.T) {
	tests := []struct {
		name  string
		setup func(s *Service)
		api   int
		check func(t *testing.T, r Report)
	}{
		{"APIが503なら異常と理由", func(*Service) {}, 503, func(t *testing.T, r Report) {
			if r.API.Status != StatusError || r.API.Error != "HTTP 503" || r.API.ResponseMs != nil {
				t.Errorf("api = %+v", r.API)
			}
		}},
		{"DBの異常はそのまま返す", func(s *Service) {
			s.DB = &fakeDB{res: service.HealthResult{Status: "error", Error: "database unreachable"}}
		}, 200, func(t *testing.T, r Report) {
			if r.DB.Status != StatusError || r.DB.Error != "database unreachable" || r.DB.ResponseMs != nil {
				t.Errorf("db = %+v", r.DB)
			}
		}},
		{"R2が未設定なら未設定と明示", func(s *Service) { s.R2 = nil }, 200, func(t *testing.T, r Report) {
			if r.R2.Status != StatusUnconfigured || r.R2.Error == "" || r.R2.ResponseMs != nil {
				t.Errorf("r2 = %+v", r.R2)
			}
		}},
		{"R2のAPIエラーはコードだけ出す", func(s *Service) {
			s.R2 = fakeBucket{err: &smithy.GenericAPIError{Code: "Forbidden", Message: "secret detail"}}
		}, 200, func(t *testing.T, r Report) {
			if r.R2.Status != StatusError || r.R2.Error != "応答エラー: Forbidden" {
				t.Errorf("r2 = %+v", r.R2)
			}
		}},
		{"クラスタ外なら未接続で偽の値を返さない", func(s *Service) { s.K8s = nil }, 200, func(t *testing.T, r Report) {
			if r.K8s.Status != StatusUnavailable || len(r.K8s.Deployments) != 0 || len(r.K8s.Pods) != 0 || r.K8s.ResponseMs != nil {
				t.Errorf("k8s = %+v", r.K8s)
			}
		}},
		{"異常なDeploymentがあれば異常", func(s *Service) {
			s.K8s = fakeCluster{deps: []Deployment{{Name: "mh-api", Status: StatusOK}, {Name: "mh-agent", Desired: 1, Status: StatusError}}}
		}, 200, func(t *testing.T, r Report) {
			if r.K8s.Status != StatusError || r.K8s.Error != "異常な Deployment: mh-agent" {
				t.Errorf("k8s = %+v", r.K8s)
			}
		}},
		{"Deploymentが0件なら異常", func(s *Service) { s.K8s = fakeCluster{} }, 200, func(t *testing.T, r Report) {
			if r.K8s.Status != StatusError {
				t.Errorf("k8s = %+v", r.K8s)
			}
		}},
		{"Kubernetes APIが403なら異常と理由", func(s *Service) { s.K8s = fakeCluster{err: statusError(403)} }, 200, func(t *testing.T, r Report) {
			if r.K8s.Status != StatusError || r.K8s.Error != "HTTP 403" {
				t.Errorf("k8s = %+v", r.K8s)
			}
		}},
		{"Kubernetes APIが応答しなければ打ち切る", func(s *Service) {
			s.K8s = fakeCluster{waitCtx: true}
			s.Opts.Timeout = 20 * time.Millisecond
		}, 200, func(t *testing.T, r Report) {
			if r.K8s.Status != StatusError || r.K8s.Error != "タイムアウトしました" {
				t.Errorf("k8s = %+v", r.K8s)
			}
		}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			s, _ := newService(t, tc.api)
			tc.setup(s)
			tc.check(t, s.Get(t.Context()))
		})
	}
}

func TestService_Get_CachesWithinTTL(t *testing.T) {
	s, db := newService(t, 200)
	now := time.Unix(1000, 0)
	s.Opts.Now = func() time.Time { return now }

	s.Get(t.Context())
	now = now.Add(29 * time.Second)
	s.Get(t.Context())
	if got := db.calls.Load(); got != 1 {
		t.Fatalf("TTL 内の再取得 = %d 回, want 1", got)
	}
	now = now.Add(2 * time.Second)
	s.Get(t.Context())
	if got := db.calls.Load(); got != 2 {
		t.Fatalf("TTL 超過後 = %d 回, want 2", got)
	}
}

func TestAPIProbe_UnreachableHost(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	url := srv.URL
	srv.Close() // 接続できないアドレスにする
	s, _ := newService(t, 200)
	s.API = &APIProbe{URL: url}
	c := s.checkAPI(t.Context())
	if c.Status != StatusError || c.Error != "接続できません" {
		t.Fatalf("api = %+v", c)
	}
}

func TestReason(t *testing.T) {
	if got := reason(errors.New("dial tcp 10.0.0.1:443: secret")); got != "接続できません" {
		t.Fatalf("内部のエラー文を出してはいけない: %q", got)
	}
}
