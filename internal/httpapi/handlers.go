package httpapi

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"github.com/o-ga09/mh-api-admin/internal/media"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/staging"
)

// 各ハンドラは Echo の束縛（c.Bind）と検証（c.Validate）で入力を型付きの構造体にし、
// サービス層には context.Context と純粋な型だけを渡す。エラーは返すだけで、整形は handler.ErrorHandler が行う。

// Health は API 死活・DB 接続可否・R2 到達可否・mh-api の Pod / Deployment の状態。画面を開くたびの取得だが、結果は短時間キャッシュする。
func (s *Server) Health(c *echo.Context) error {
	return c.JSON(http.StatusOK, s.Checks.Get(c.Request().Context()))
}

type fieldDTO struct {
	Name       string `json:"name"`
	Label      string `json:"label"`
	Type       string `json:"type"` // string / text / int
	Required   bool   `json:"required"`
	MaxLength  int    `json:"maxLength,omitempty"`
	Min        *int   `json:"min,omitempty"`
	Digits     bool   `json:"digits,omitempty"`
	Searchable bool   `json:"searchable"`
	RefTo      string `json:"refTo,omitempty"` // "type.field"
}

type resourceDTO struct {
	Name       string     `json:"name"`
	Label      string     `json:"label"`
	BusinessID string     `json:"businessId,omitempty"`
	NameField  string     `json:"nameField"`
	Fields     []fieldDTO `json:"fields"`
}

// Resources は管理できるデータ種別とその項目の定義（UI のフォーム生成用）。
func (s *Server) Resources(c *echo.Context) error {
	var out []resourceDTO
	for _, res := range model.Resources() {
		d := resourceDTO{Name: res.Name, Label: res.Label, BusinessID: res.BusinessID, NameField: res.NameField}
		for _, f := range res.Fields {
			fd := fieldDTO{Name: f.Name, Label: f.Label, Type: string(f.Kind), Required: f.Required,
				MaxLength: f.MaxLen, Min: f.Min, Digits: f.Digits, Searchable: f.Searchable}
			if f.Ref != nil {
				fd.RefTo = f.Ref.Resource + "." + f.Ref.Field
			}
			d.Fields = append(d.Fields, fd)
		}
		out = append(out, d)
	}
	return c.JSON(http.StatusOK, map[string]any{"resources": out})
}

// bind は束縛と検証をまとめて行う。
func bind(c *echo.Context, dst any) error {
	if err := c.Bind(dst); err != nil {
		return err
	}
	return c.Validate(dst)
}

// PageParams は一覧共通のページング指定。
type PageParams struct {
	Page     int `query:"page" validate:"gte=0"`
	PageSize int `query:"pageSize" validate:"gte=0,lte=100"`
}

// 埋め込む構造体は公開（大文字始まり）の型にする。Echo v5 の束縛は、小文字始まりの型の埋め込みフィールドには値を設定できない（CanSet が偽）。
type IDParam struct {
	ID uint64 `param:"id" validate:"gt=0"`
}

type listDataParams struct {
	PageParams
	Type           string `param:"type"`
	Q              string `query:"q" validate:"max=200"`
	Sort           string `query:"sort" validate:"max=64"`
	IncludeDeleted bool   `query:"includeDeleted"`
}

// ListData: ?q=&includeDeleted=&page=&pageSize=&sort=&filter.<項目>=値
func (s *Server) ListData(c *echo.Context) error {
	var p listDataParams
	if err := bind(c, &p); err != nil {
		return err
	}
	page, err := s.Data.List(c.Request().Context(), p.Type, repository.ListQuery{
		Q: p.Q, Sort: p.Sort, IncludeDeleted: p.IncludeDeleted, Page: p.Page, PageSize: p.PageSize,
		Filters: prefixed(c.QueryParams(), "filter."),
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, page)
}

type writeParams struct {
	IDParam
	Type   string         `param:"type"`
	Values map[string]any `json:"values" validate:"required"`
}

func (s *Server) CreateData(c *echo.Context) error {
	var p struct {
		Type   string         `param:"type"`
		Values map[string]any `json:"values" validate:"required"`
	}
	if err := bind(c, &p); err != nil {
		return err
	}
	rec, err := s.Data.Create(c.Request().Context(), p.Type, p.Values)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, rec)
}

type getDataParams struct {
	IDParam
	Type           string `param:"type"`
	IncludeDeleted bool   `query:"includeDeleted"`
}

func (s *Server) GetData(c *echo.Context) error {
	var p getDataParams
	if err := bind(c, &p); err != nil {
		return err
	}
	rec, err := s.Data.Get(c.Request().Context(), p.Type, p.ID, p.IncludeDeleted)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rec)
}

func (s *Server) UpdateData(c *echo.Context) error {
	var p writeParams
	if err := bind(c, &p); err != nil {
		return err
	}
	rec, err := s.Data.Update(c.Request().Context(), p.Type, p.ID, p.Values)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rec)
}

func (s *Server) DeleteData(c *echo.Context) error {
	var p struct {
		IDParam
		Type string `param:"type"`
	}
	if err := bind(c, &p); err != nil {
		return err
	}
	if err := s.Data.Delete(c.Request().Context(), p.Type, p.ID); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}

// ---- ステージング ----

type stagingDTO struct {
	ID               uint64          `json:"id"`
	JobID            string          `json:"jobId"`
	MediaID          *uint64         `json:"mediaId"`
	Resource         string          `json:"resource"`
	Operation        string          `json:"operation"`
	TargetID         *uint64         `json:"targetId"`
	Extracted        json.RawMessage `json:"extracted"`
	Corrected        json.RawMessage `json:"corrected"`
	Payload          json.RawMessage `json:"payload"` // 承認時に反映される値（修正後があればそれ）
	ValidationErrors json.RawMessage `json:"validationErrors"`
	Status           string          `json:"status"`
	RejectReason     *string         `json:"rejectReason"`
	ReviewedBy       *string         `json:"reviewedBy"`
	ReviewedAt       *time.Time      `json:"reviewedAt"`
	AppliedID        *uint64         `json:"appliedId"`
	CreatedAt        time.Time       `json:"createdAt"`
}

func raw(s *string) json.RawMessage {
	if s == nil || *s == "" {
		return json.RawMessage("null")
	}
	return json.RawMessage(*s)
}

func toStagingDTO(m model.StagingItem) stagingDTO {
	ex := m.Extracted
	return stagingDTO{
		ID: m.ID, JobID: m.JobID, MediaID: m.MediaID, Resource: m.Resource, Operation: m.Operation, TargetID: m.TargetID,
		Extracted: raw(&ex), Corrected: raw(m.Corrected), Payload: json.RawMessage(m.Payload()),
		ValidationErrors: raw(m.ValidationErrors), Status: m.Status, RejectReason: m.RejectReason,
		ReviewedBy: m.ReviewedByEmail, ReviewedAt: m.ReviewedAt, AppliedID: m.AppliedID, CreatedAt: m.CreatedAt,
	}
}

type listStagingParams struct {
	PageParams
	Status   string `query:"status" validate:"omitempty,oneof=pending registered rejected"`
	Resource string `query:"resource" validate:"max=64"`
	JobID    string `query:"jobId" validate:"max=64"`
}

func (s *Server) ListStaging(c *echo.Context) error {
	var p listStagingParams
	if err := bind(c, &p); err != nil {
		return err
	}
	page, err := s.Staging.List(c.Request().Context(), repository.StagingQuery{
		Status: p.Status, Resource: p.Resource, JobID: p.JobID, Page: p.Page, PageSize: p.PageSize,
	})
	if err != nil {
		return err
	}
	out := service.Page[stagingDTO]{Items: make([]stagingDTO, 0, len(page.Items)), Total: page.Total, Page: page.Page, PageSize: page.PageSize}
	for _, it := range page.Items {
		out.Items = append(out.Items, toStagingDTO(it))
	}
	return c.JSON(http.StatusOK, out)
}

type createStagingParams struct {
	JobID     string          `json:"jobId" validate:"required,max=64"`
	Resource  string          `json:"resource" validate:"required,max=64"`
	Operation string          `json:"operation" validate:"omitempty,oneof=create update"`
	TargetID  *uint64         `json:"targetId" validate:"omitempty,gt=0"`
	MediaID   *uint64         `json:"mediaId" validate:"omitempty,gt=0"`
	Extracted json.RawMessage `json:"extracted" validate:"required"`
}

// CreateStaging は抽出結果の候補を pending で登録する（承認されるまで本番には入らない）。
func (s *Server) CreateStaging(c *echo.Context) error {
	var p createStagingParams
	if err := bind(c, &p); err != nil {
		return err
	}
	it, err := s.Staging.Create(c.Request().Context(), staging.CreateInput{
		JobID: p.JobID, Resource: p.Resource, Operation: p.Operation, TargetID: p.TargetID, MediaID: p.MediaID, Extracted: p.Extracted,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, toStagingDTO(*it))
}

func (s *Server) GetStaging(c *echo.Context) error {
	var p IDParam
	if err := bind(c, &p); err != nil {
		return err
	}
	it, err := s.Staging.Get(c.Request().Context(), p.ID)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toStagingDTO(*it))
}

func (s *Server) ApproveStaging(c *echo.Context) error {
	var p IDParam
	if err := bind(c, &p); err != nil {
		return err
	}
	it, err := s.Staging.Approve(c.Request().Context(), p.ID)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toStagingDTO(*it))
}

type rejectParams struct {
	IDParam
	Reason string `json:"reason" validate:"max=500"`
}

func (s *Server) RejectStaging(c *echo.Context) error {
	var p rejectParams
	if err := bind(c, &p); err != nil {
		return err
	}
	it, err := s.Staging.Reject(c.Request().Context(), p.ID, p.Reason)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toStagingDTO(*it))
}

// ---- 素材（R2 の署名付き URL）----

type mediaDTO struct {
	ID          uint64    `json:"id"`
	Kind        string    `json:"kind"`
	Key         string    `json:"key"`
	Filename    string    `json:"filename"`
	ContentType string    `json:"contentType"`
	Size        int64     `json:"size"`
	CreatedAt   time.Time `json:"createdAt"`
}

func toMediaDTO(a *model.MediaAsset) mediaDTO {
	return mediaDTO{ID: a.ID, Kind: a.Kind, Key: a.ObjectKey, Filename: a.Filename, ContentType: a.ContentType, Size: a.SizeBytes, CreatedAt: a.CreatedAt}
}

type uploadURLParams struct {
	Kind        string `json:"kind" validate:"required"`
	Filename    string `json:"filename" validate:"required"`
	ContentType string `json:"contentType" validate:"required"`
	Size        int64  `json:"size" validate:"required,gt=0"`
}

// IssueUploadURL は素材の PUT 用の署名付き URL を発行し、メタデータを保存する。
func (s *Server) IssueUploadURL(c *echo.Context) error {
	var p uploadURLParams
	if err := bind(c, &p); err != nil {
		return err
	}
	up, err := s.Media.IssueUpload(c.Request().Context(), media.UploadRequest{
		Kind: p.Kind, Filename: p.Filename, ContentType: p.ContentType, Size: p.Size,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, map[string]any{
		"media": toMediaDTO(up.Asset), "url": up.URL, "method": http.MethodPut, "headers": up.Headers, "expiresAt": up.ExpiresAt.UTC(),
	})
}

// IssueViewURL は素材の GET 用の署名付き URL を発行する。
func (s *Server) IssueViewURL(c *echo.Context) error {
	var p IDParam
	if err := bind(c, &p); err != nil {
		return err
	}
	v, err := s.Media.IssueView(c.Request().Context(), p.ID)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, map[string]any{"media": toMediaDTO(v.Asset), "url": v.URL, "expiresAt": v.ExpiresAt.UTC()})
}

// ---- 監査ログ ----

type auditDTO struct {
	ID         uint64    `json:"id"`
	At         time.Time `json:"at"`
	Actor      string    `json:"actor"` // email
	ActorSub   string    `json:"actorSub"`
	Table      string    `json:"table"`
	PrimaryKey string    `json:"primaryKey"`
	Operation  string    `json:"operation"`
	StagingID  *uint64   `json:"stagingId"`
}

type listAuditParams struct {
	PageParams
	Table     string     `query:"table" validate:"max=64"`
	Operation string     `query:"operation" validate:"omitempty,oneof=create update delete"`
	Actor     string     `query:"actor" validate:"max=255"`
	From      *time.Time `query:"from" format:"date-time"`
	To        *time.Time `query:"to" format:"date-time"`
}

func (s *Server) ListAudit(c *echo.Context) error {
	var p listAuditParams
	if err := bind(c, &p); err != nil {
		return err
	}
	page, err := s.Audit.List(c.Request().Context(), repository.AuditQuery{
		Table: p.Table, Operation: p.Operation, Actor: p.Actor, From: p.From, To: p.To, Page: p.Page, PageSize: p.PageSize,
	})
	if err != nil {
		return err
	}
	out := service.Page[auditDTO]{Items: make([]auditDTO, 0, len(page.Items)), Total: page.Total, Page: page.Page, PageSize: page.PageSize}
	for _, a := range page.Items {
		out.Items = append(out.Items, auditDTO{ID: a.ID, At: a.At.UTC(), Actor: a.ActorEmail, ActorSub: a.ActorSub,
			Table: a.Table, PrimaryKey: a.PrimaryKey, Operation: a.Operation, StagingID: a.StagingID})
	}
	return c.JSON(http.StatusOK, out)
}

// prefixed はクエリのうち prefix で始まるキーを、prefix を除いたキーで返す（filter.<項目> 用）。
func prefixed(q map[string][]string, prefix string) map[string]string {
	var out map[string]string
	for k, v := range q {
		if len(k) > len(prefix) && k[:len(prefix)] == prefix && len(v) > 0 {
			if out == nil {
				out = map[string]string{}
			}
			out[k[len(prefix):]] = v[0]
		}
	}
	return out
}
