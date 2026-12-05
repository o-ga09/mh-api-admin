package health

import (
	"encoding/pem"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

const deploymentsJSON = `{"items":[
 {"metadata":{"name":"mh-mcp"},"spec":{"replicas":1},"status":{"readyReplicas":1}},
 {"metadata":{"name":"mh-api"},"spec":{"replicas":2},"status":{"readyReplicas":2}},
 {"metadata":{"name":"mh-agent"},"spec":{"replicas":1},"status":{}},
 {"metadata":{"name":"paused"},"spec":{"replicas":0},"status":{}},
 {"metadata":{"name":"default-replicas"},"spec":{},"status":{"readyReplicas":1}}
]}`

const podsJSON = `{"items":[
 {"metadata":{"name":"mh-api-b","labels":{"app":"mh-api"}},"status":{"phase":"Running","startTime":"2026-12-01T00:00:00Z","containerStatuses":[{"ready":true,"restartCount":1,"state":{"running":{}}}]}},
 {"metadata":{"name":"mh-agent-a","labels":{"app":"mh-agent"}},"status":{"phase":"Running","containerStatuses":[{"ready":false,"restartCount":14,"state":{"waiting":{"reason":"CrashLoopBackOff"}}}]}},
 {"metadata":{"name":"migration-x"},"status":{"phase":"Succeeded","containerStatuses":[{"ready":false,"restartCount":0,"state":{"terminated":{"reason":"Completed"}}}]}},
 {"metadata":{"name":"pending-y"},"status":{"phase":"Pending"}}
]}`

func newK8s(t *testing.T) (*K8sClient, *[]*http.Request) {
	t.Helper()
	var seen []*http.Request
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = append(seen, r)
		if r.Header.Get("Authorization") != "Bearer sa-token" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch r.URL.Path {
		case "/apis/apps/v1/namespaces/mh-api/deployments":
			_, _ = w.Write([]byte(deploymentsJSON))
		case "/api/v1/namespaces/mh-api/pods":
			_, _ = w.Write([]byte(podsJSON))
		default:
			w.WriteHeader(http.StatusForbidden)
		}
	}))
	t.Cleanup(srv.Close)
	return &K8sClient{BaseURL: srv.URL, Token: func() (string, error) { return "sa-token", nil }, Client: srv.Client()}, &seen
}

func TestK8sClient_Deployments(t *testing.T) {
	c, seen := newK8s(t)
	got, err := c.Deployments(t.Context(), "mh-api")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]Deployment{
		"mh-agent":         {Name: "mh-agent", Desired: 1, Ready: 0, Status: StatusError, Note: "Ready な Pod が 0 / 1 です"},
		"mh-api":           {Name: "mh-api", Desired: 2, Ready: 2, Status: StatusOK},
		"mh-mcp":           {Name: "mh-mcp", Desired: 1, Ready: 1, Status: StatusOK},
		"paused":           {Name: "paused", Desired: 0, Ready: 0, Status: StatusOK},
		"default-replicas": {Name: "default-replicas", Desired: 1, Ready: 1, Status: StatusOK},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d deployments: %+v", len(got), got)
	}
	for _, d := range got {
		if d != want[d.Name] {
			t.Errorf("%s = %+v, want %+v", d.Name, d, want[d.Name])
		}
	}
	if got[0].Name != "default-replicas" {
		t.Errorf("名前順ではない: %v", got[0].Name)
	}
	if len(*seen) != 1 || (*seen)[0].Method != http.MethodGet {
		t.Errorf("GET 以外のリクエストがある")
	}
}

func TestK8sClient_Pods(t *testing.T) {
	c, _ := newK8s(t)
	got, err := c.Pods(t.Context(), "mh-api")
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]Pod{}
	for _, p := range got {
		by[p.Name] = p
	}
	if p := by["mh-api-b"]; p.Status != StatusOK || p.Ready != "1/1" || p.Restarts != 1 || p.App != "mh-api" || p.StartedAt == nil {
		t.Errorf("mh-api-b = %+v", p)
	}
	if p := by["mh-agent-a"]; p.Status != StatusError || p.Note != "CrashLoopBackOff" || p.Restarts != 14 || p.Ready != "0/1" {
		t.Errorf("mh-agent-a = %+v", p)
	}
	if p := by["migration-x"]; p.Status != StatusOK {
		t.Errorf("完了した Job の Pod は正常: %+v", p)
	}
	if p := by["pending-y"]; p.Status != StatusError {
		t.Errorf("pending-y = %+v", p)
	}
}

func TestK8sClient_Errors(t *testing.T) {
	c, _ := newK8s(t)
	if _, err := c.Deployments(t.Context(), "other"); err == nil || reason(err) != "HTTP 403" {
		t.Fatalf("RBAC 外の namespace は 403 になる: %v", err)
	}
	c.Token = func() (string, error) { return "wrong", nil }
	if _, err := c.Pods(t.Context(), "mh-api"); reason(err) != "HTTP 401" {
		t.Fatalf("err = %v", err)
	}
}

func TestInCluster_OutsideCluster(t *testing.T) {
	saDir = t.TempDir() // トークンの無い場所
	t.Cleanup(func() { saDir = "/var/run/secrets/kubernetes.io/serviceaccount" })
	t.Setenv("KUBERNETES_SERVICE_HOST", "")
	if _, err := InCluster(); err != ErrNotInCluster {
		t.Fatalf("err = %v, want ErrNotInCluster", err)
	}
	// 環境変数があってもトークンが無ければクラスタ外として扱う（ローカルの開発機で偶然設定されていても偽らない）
	t.Setenv("KUBERNETES_SERVICE_HOST", "10.43.0.1")
	t.Setenv("KUBERNETES_SERVICE_PORT", "443")
	if _, err := InCluster(); err != ErrNotInCluster {
		t.Fatalf("err = %v, want ErrNotInCluster", err)
	}
}

func TestJudgePod(t *testing.T) {
	tests := []struct {
		name         string
		phase        string
		ready, total int
		waiting      string
		want         string
	}{
		{"Running で全コンテナ Ready", "Running", 2, 2, "", StatusOK},
		{"Running でも Ready が足りない", "Running", 1, 2, "", StatusError},
		{"コンテナが無い Running は異常", "Running", 0, 0, "", StatusError},
		{"Succeeded", "Succeeded", 0, 1, "", StatusOK},
		{"Failed", "Failed", 0, 1, "", StatusError},
		{"待機理由つき", "Pending", 0, 1, "ImagePullBackOff", StatusError},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got, _ := judgePod(tc.phase, tc.ready, tc.total, tc.waiting); got != tc.want {
				t.Errorf("got %s, want %s", got, tc.want)
			}
		})
	}
}

func TestLoadCA_Invalid(t *testing.T) {
	p := filepath.Join(t.TempDir(), "ca.crt")
	if err := os.WriteFile(p, []byte("not pem"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadCA(p); err == nil {
		t.Fatal("不正な CA はエラー")
	}
}

// ServiceAccount のトークンと CA 証明書から TLS のクライアントを作り、Bearer トークンつきで GET できること。
func TestInCluster_Success(t *testing.T) {
	var auth string
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		_, _ = w.Write([]byte(deploymentsJSON))
	}))
	t.Cleanup(srv.Close)

	dir := t.TempDir()
	pemBytes := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: srv.Certificate().Raw})
	if err := os.WriteFile(filepath.Join(dir, "ca.crt"), pemBytes, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "token"), []byte("projected-token\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	saDir = dir
	t.Cleanup(func() { saDir = "/var/run/secrets/kubernetes.io/serviceaccount" })
	host, port, _ := net.SplitHostPort(srv.Listener.Addr().String())
	t.Setenv("KUBERNETES_SERVICE_HOST", host)
	t.Setenv("KUBERNETES_SERVICE_PORT", port)

	c, err := InCluster()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Deployments(t.Context(), "mh-api"); err != nil {
		t.Fatal(err)
	}
	if auth != "Bearer projected-token" {
		t.Fatalf("Authorization = %q", auth)
	}
}
