package health

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"time"
)

// Deployment は Deployment の状態。Status は正常 / 異常のみ（Ready な Pod の数が希望数に足りなければ異常）。
type Deployment struct {
	Name    string `json:"name"`
	Desired int    `json:"desired"`
	Ready   int    `json:"ready"`
	Status  string `json:"status"`
	Note    string `json:"note,omitempty"`
}

// Pod は Pod の状態。App は app ラベルの値（Deployment との対応を見る用）。
type Pod struct {
	Name      string     `json:"name"`
	App       string     `json:"app,omitempty"`
	Phase     string     `json:"phase"`
	Ready     string     `json:"ready"` // 準備できたコンテナ数 / コンテナ数
	Restarts  int        `json:"restarts"`
	StartedAt *time.Time `json:"startedAt,omitempty"`
	Status    string     `json:"status"`
	Note      string     `json:"note,omitempty"`
}

// ClusterReader は Kubernetes API の読み取り（namespace 内の Deployment と Pod）。
type ClusterReader interface {
	Deployments(ctx context.Context, namespace string) ([]Deployment, error)
	Pods(ctx context.Context, namespace string) ([]Pod, error)
}

func (s *Service) checkK8s(ctx context.Context) K8sCheck {
	checkedAt := s.now().UTC()
	out := K8sCheck{Namespace: s.Namespace, Deployments: []Deployment{}, Pods: []Pod{}}
	out.CheckedAt = checkedAt
	if s.K8s == nil {
		out.Status = StatusUnavailable
		out.Error = "クラスタ内で動いていないため、Kubernetes API に接続できません"
		return out
	}
	ctx, cancel := context.WithTimeout(ctx, s.timeout())
	defer cancel()
	var deps []Deployment
	var pods []Pod
	ms, err := s.measure(func() (err error) {
		if deps, err = s.K8s.Deployments(ctx, s.Namespace); err != nil {
			return err
		}
		pods, err = s.K8s.Pods(ctx, s.Namespace)
		return err
	})
	if err != nil {
		out.Status, out.Error = StatusError, reason(err)
		return out
	}
	out.ResponseMs = &ms
	out.Deployments, out.Pods = nonNil(deps), nonNilPods(pods)
	out.Status = StatusOK
	var bad []string
	for _, d := range deps {
		if d.Status != StatusOK {
			bad = append(bad, d.Name)
		}
	}
	switch {
	case len(deps) == 0:
		out.Status, out.Error = StatusError, "namespace "+s.Namespace+" に Deployment が見つかりません"
	case len(bad) > 0:
		out.Status, out.Error = StatusError, "異常な Deployment: "+strings.Join(bad, ", ")
	}
	return out
}

func nonNil(d []Deployment) []Deployment {
	if d == nil {
		return []Deployment{}
	}
	return d
}

func nonNilPods(p []Pod) []Pod {
	if p == nil {
		return []Pod{}
	}
	return p
}

// ---- Kubernetes API のクライアント（標準の net/http。読み取りの GET だけ） ----

// saDir は Pod に自動でマウントされる ServiceAccount の情報の場所（テストで差し替える）。
var saDir = "/var/run/secrets/kubernetes.io/serviceaccount"

// ErrNotInCluster は Pod の中で動いていない（ServiceAccount の情報が無い）ことを表す。
var ErrNotInCluster = errors.New("not running in a Kubernetes cluster")

// K8sClient は ServiceAccount のトークンで Kubernetes API を GET する ClusterReader。
type K8sClient struct {
	BaseURL string
	// Token は呼び出しのたびに読む（projected token は定期的に更新されるため）。
	Token  func() (string, error)
	Client *http.Client
}

// InCluster は Pod の ServiceAccount（トークン・CA 証明書）から K8sClient を作る。クラスタ外なら ErrNotInCluster。
func InCluster() (*K8sClient, error) {
	host, port := os.Getenv("KUBERNETES_SERVICE_HOST"), os.Getenv("KUBERNETES_SERVICE_PORT")
	if host == "" || port == "" {
		return nil, ErrNotInCluster
	}
	tokenPath := saDir + "/token"
	if _, err := os.Stat(tokenPath); err != nil {
		return nil, ErrNotInCluster
	}
	pool, err := loadCA(saDir + "/ca.crt")
	if err != nil {
		return nil, err
	}
	return &K8sClient{
		BaseURL: "https://" + joinHostPort(host, port),
		Token: func() (string, error) {
			b, err := os.ReadFile(tokenPath)
			return strings.TrimSpace(string(b)), err
		},
		Client: newTLSClient(pool),
	}, nil
}

func (c *K8sClient) get(ctx context.Context, path string, into any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.BaseURL+path, nil)
	if err != nil {
		return err
	}
	tok, err := c.Token()
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Accept", "application/json")
	hc := c.Client
	if hc == nil {
		hc = http.DefaultClient
	}
	resp, err := hc.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return statusError(resp.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(into)
}

type k8sMeta struct {
	Name              string            `json:"name"`
	Labels            map[string]string `json:"labels"`
	DeletionTimestamp *time.Time        `json:"deletionTimestamp"`
}

func (c *K8sClient) Deployments(ctx context.Context, namespace string) ([]Deployment, error) {
	var list struct {
		Items []struct {
			Metadata k8sMeta `json:"metadata"`
			Spec     struct {
				Replicas *int `json:"replicas"`
			} `json:"spec"`
			Status struct {
				ReadyReplicas int `json:"readyReplicas"`
			} `json:"status"`
		} `json:"items"`
	}
	if err := c.get(ctx, "/apis/apps/v1/namespaces/"+url.PathEscape(namespace)+"/deployments", &list); err != nil {
		return nil, err
	}
	out := make([]Deployment, 0, len(list.Items))
	for _, it := range list.Items {
		desired := 1 // spec.replicas の既定値
		if it.Spec.Replicas != nil {
			desired = *it.Spec.Replicas
		}
		out = append(out, judgeDeployment(it.Metadata.Name, desired, it.Status.ReadyReplicas))
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

// judgeDeployment は Ready な Pod の数が希望数に満たなければ異常にする（希望数 0 は意図した停止として正常）。
func judgeDeployment(name string, desired, ready int) Deployment {
	d := Deployment{Name: name, Desired: desired, Ready: ready, Status: StatusOK}
	if ready < desired {
		d.Status = StatusError
		d.Note = fmt.Sprintf("Ready な Pod が %d / %d です", ready, desired)
	}
	return d
}

func (c *K8sClient) Pods(ctx context.Context, namespace string) ([]Pod, error) {
	var list struct {
		Items []struct {
			Metadata k8sMeta `json:"metadata"`
			Status   struct {
				Phase             string     `json:"phase"`
				StartTime         *time.Time `json:"startTime"`
				ContainerStatuses []struct {
					Ready        bool `json:"ready"`
					RestartCount int  `json:"restartCount"`
					State        struct {
						Waiting *struct {
							Reason string `json:"reason"`
						} `json:"waiting"`
						Terminated *struct {
							Reason string `json:"reason"`
						} `json:"terminated"`
					} `json:"state"`
				} `json:"containerStatuses"`
			} `json:"status"`
		} `json:"items"`
	}
	if err := c.get(ctx, "/api/v1/namespaces/"+url.PathEscape(namespace)+"/pods", &list); err != nil {
		return nil, err
	}
	out := make([]Pod, 0, len(list.Items))
	for _, it := range list.Items {
		p := Pod{Name: it.Metadata.Name, App: it.Metadata.Labels["app"], Phase: it.Status.Phase, StartedAt: it.Status.StartTime}
		total, ready, reason := len(it.Status.ContainerStatuses), 0, ""
		for _, cs := range it.Status.ContainerStatuses {
			p.Restarts += cs.RestartCount
			if cs.Ready {
				ready++
			}
			if cs.State.Waiting != nil && reason == "" {
				reason = cs.State.Waiting.Reason
			}
		}
		p.Ready = fmt.Sprintf("%d/%d", ready, total)
		p.Status, p.Note = judgePod(p.Phase, ready, total, reason)
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

// judgePod は Running でコンテナがすべて Ready、または正常終了（Job の Pod）なら正常。それ以外は異常。
func judgePod(phase string, ready, total int, waitingReason string) (status, note string) {
	switch {
	case phase == "Succeeded":
		return StatusOK, ""
	case phase == "Running" && ready == total && total > 0:
		return StatusOK, ""
	case waitingReason != "":
		return StatusError, waitingReason
	default:
		return StatusError, fmt.Sprintf("%s（Ready %d/%d）", phase, ready, total)
	}
}
