package httpapi

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/extract"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

// ---- 素材の一覧 ----

type listMediaParams struct {
	PageParams
	Kind string `query:"kind" validate:"omitempty,oneof=image video"`
}

// ListMedia は素材（アップロード済みのメタデータ）を新しい順に返す。R2 には接続しない。
func (s *Server) ListMedia(c *echo.Context) error {
	var p listMediaParams
	if err := bind(c, &p); err != nil {
		return err
	}
	page, err := s.Media.List(c.Request().Context(), repository.MediaQuery{Kind: p.Kind, Page: p.Page, PageSize: p.PageSize})
	if err != nil {
		return err
	}
	out := service.Page[mediaDTO]{Items: make([]mediaDTO, 0, len(page.Items)), Total: page.Total, Page: page.Page, PageSize: page.PageSize}
	for i := range page.Items {
		out.Items = append(out.Items, toMediaDTO(&page.Items[i]))
	}
	return c.JSON(http.StatusOK, out)
}

// ---- ステージングの修正後データ ----

type saveCorrectedParams struct {
	IDParam
	// 修正後の JSON オブジェクト。null で修正を取り消す。キー自体が無いと 422。
	Corrected json.RawMessage `json:"corrected" validate:"required"`
}

// SaveCorrected は pending の候補の修正後データを保存し、修正後の値で検証し直す。
func (s *Server) SaveCorrected(c *echo.Context) error {
	var p saveCorrectedParams
	if err := bind(c, &p); err != nil {
		return err
	}
	it, err := s.Staging.SaveCorrected(c.Request().Context(), p.ID, p.Corrected)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toStagingDTO(*it))
}

// ---- 抽出ジョブ ----

type reviewDTO struct {
	Pending    int `json:"pending"`
	Registered int `json:"registered"`
	Rejected   int `json:"rejected"`
}

type jobDTO struct {
	ID            uint64     `json:"id"`
	MediaID       uint64     `json:"mediaId"`
	Media         *mediaDTO  `json:"media"`
	Resource      string     `json:"resource"`
	Note          *string    `json:"note"`
	Status        string     `json:"status"`
	Model         string     `json:"model"`
	Attempts      int        `json:"attempts"`
	FailureReason *string    `json:"failureReason"`
	Candidates    int        `json:"candidates"`
	Review        reviewDTO  `json:"review"`
	InputTokens   *int64     `json:"inputTokens"`
	OutputTokens  *int64     `json:"outputTokens"`
	CreatedBy     string     `json:"createdBy"`
	CreatedAt     time.Time  `json:"createdAt"`
	StartedAt     *time.Time `json:"startedAt"`
	FinishedAt    *time.Time `json:"finishedAt"`
}

func toJobDTO(v extract.JobView) jobDTO {
	j := v.Job
	d := jobDTO{
		ID: j.ID, MediaID: j.MediaID, Resource: j.Resource, Note: j.Note, Status: v.Status, Model: j.Model, Attempts: j.Attempts,
		FailureReason: j.FailureReason, Candidates: j.Candidates, Review: reviewDTO{v.Pending, v.Registered, v.Rejected},
		InputTokens: j.InputTokens, OutputTokens: j.OutputTokens, CreatedBy: j.CreatedByEmail, CreatedAt: j.CreatedAt.UTC(),
		StartedAt: j.StartedAt, FinishedAt: j.FinishedAt,
	}
	if v.Media != nil {
		m := toMediaDTO(v.Media)
		d.Media = &m
	}
	return d
}

type listJobsParams struct {
	PageParams
	Status   string `query:"status" validate:"omitempty,oneof=uploaded extracting extracted failed registered rejected"`
	Resource string `query:"resource" validate:"max=64"`
	MediaID  uint64 `query:"mediaId"`
}

func (s *Server) ListExtractionJobs(c *echo.Context) error {
	var p listJobsParams
	if err := bind(c, &p); err != nil {
		return err
	}
	page, err := s.Extract.List(c.Request().Context(), extract.ListQuery{
		Status: p.Status, Resource: p.Resource, MediaID: p.MediaID, Page: p.Page, PageSize: p.PageSize,
	})
	if err != nil {
		return err
	}
	out := service.Page[jobDTO]{Items: make([]jobDTO, 0, len(page.Items)), Total: page.Total, Page: page.Page, PageSize: page.PageSize}
	for _, v := range page.Items {
		out.Items = append(out.Items, toJobDTO(v))
	}
	return c.JSON(http.StatusOK, out)
}

type createJobParams struct {
	MediaID  uint64 `json:"mediaId" validate:"required,gt=0"`
	Resource string `json:"resource" validate:"required,max=64"`
	Note     string `json:"note" validate:"max=500"`
}

// CreateExtractionJob は抽出ジョブを待機状態で作る（実行はサーバー内のワーカー）。Vertex AI・R2 が未設定なら 503、
// 1 日あたりの上限に達していれば 429。
func (s *Server) CreateExtractionJob(c *echo.Context) error {
	var p createJobParams
	if err := bind(c, &p); err != nil {
		return err
	}
	v, err := s.Extract.Create(c.Request().Context(), extract.CreateInput{MediaID: p.MediaID, Resource: p.Resource, Note: p.Note})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, toJobDTO(*v))
}

func (s *Server) GetExtractionJob(c *echo.Context) error {
	var p IDParam
	if err := bind(c, &p); err != nil {
		return err
	}
	v, err := s.Extract.Get(c.Request().Context(), p.ID)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toJobDTO(*v))
}

// RetryExtractionJob は失敗したジョブを待機に戻す。失敗以外は 409。
func (s *Server) RetryExtractionJob(c *echo.Context) error {
	var p IDParam
	if err := bind(c, &p); err != nil {
		return err
	}
	v, err := s.Extract.Retry(c.Request().Context(), p.ID)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toJobDTO(*v))
}
