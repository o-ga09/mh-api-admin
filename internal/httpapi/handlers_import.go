package httpapi

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v5"
)

type importCSVParams struct {
	Resource string `json:"resource" validate:"required,max=64"`
	CSV      string `json:"csv" validate:"required"`
}

type importResultDTO struct {
	JobID     string `json:"jobId"`
	Resource  string `json:"resource"`
	Total     int    `json:"total"`
	Submitted int    `json:"submitted"`
	Updated   int    `json:"updated"`
	Skipped   int    `json:"skipped"`
}

// ImportCSV は CSV の行を、ステージングへ pending で登録する（承認されるまで本番には入らない）。
// 本番に同じ行がある行は登録しない。形式の誤りがあれば 1 件も登録せず 422 を返す。
func (s *Server) ImportCSV(c *echo.Context) error {
	var p importCSVParams
	if err := bind(c, &p); err != nil {
		return err
	}
	res, err := s.Staging.ImportCSV(c.Request().Context(), p.Resource, strings.NewReader(p.CSV))
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, importResultDTO{JobID: res.JobID, Resource: res.Resource, Total: res.Total, Submitted: res.Submitted, Updated: res.Updated, Skipped: res.Skipped})
}

type approveBatchParams struct {
	JobID   string `json:"jobId" validate:"required,max=64"`
	AfterID uint64 `json:"afterId"`
	Limit   int    `json:"limit" validate:"gte=0,lte=500"`
}

type batchFailureDTO struct {
	ID      uint64 `json:"id"`
	Message string `json:"message"`
}

type approveBatchDTO struct {
	Approved    int               `json:"approved"`
	Failed      []batchFailureDTO `json:"failed"`
	FailedCount int               `json:"failedCount"`
	LastID      uint64            `json:"lastId"`
	HasMore     bool              `json:"hasMore"`
}

// ApproveBatch はジョブの承認待ちの候補を、id の昇順で afterId より後から最大 limit 件、1 件ずつ承認する。
// 承認できなかった候補は failed に入り、pending のまま残る。hasMore が偽になるまで、lastId を afterId に渡して繰り返す。
func (s *Server) ApproveBatch(c *echo.Context) error {
	var p approveBatchParams
	if err := bind(c, &p); err != nil {
		return err
	}
	res, err := s.Staging.ApproveJob(c.Request().Context(), p.JobID, p.AfterID, p.Limit)
	if err != nil {
		return err
	}
	out := approveBatchDTO{Approved: res.Approved, Failed: make([]batchFailureDTO, 0, len(res.Failed)), FailedCount: res.FailedN, LastID: res.LastID, HasMore: res.HasMore}
	for _, f := range res.Failed {
		out.Failed = append(out.Failed, batchFailureDTO{ID: f.ID, Message: f.Message})
	}
	return c.JSON(http.StatusOK, out)
}
