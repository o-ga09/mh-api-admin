package httpapi

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"github.com/o-ga09/mh-api-admin/api/internal/model"
	"github.com/o-ga09/mh-api-admin/api/internal/repository"
	"github.com/o-ga09/mh-api-admin/api/internal/service"
)

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	res := s.Data.Health(r.Context())
	writeJSON(w, http.StatusOK, map[string]service.HealthResult{"db": res})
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
	RefTo      string `json:"refTo,omitempty"` // "resource.field"
}

type resourceDTO struct {
	Name       string     `json:"name"`
	Label      string     `json:"label"`
	BusinessID string     `json:"businessId,omitempty"`
	NameField  string     `json:"nameField"`
	Fields     []fieldDTO `json:"fields"`
}

// resources は管理できるデータ種別とその項目の定義（UI のフォーム生成用）。
func (s *Server) resources(w http.ResponseWriter, r *http.Request) {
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
	writeJSON(w, http.StatusOK, map[string]any{"resources": out})
}

func intParam(r *http.Request, name string) (int, error) {
	v := r.URL.Query().Get(name)
	if v == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 0 {
		return 0, &service.BadRequestError{Message: name + " must be a non-negative integer"}
	}
	return n, nil
}

func boolParam(r *http.Request, name string) (bool, error) {
	v := r.URL.Query().Get(name)
	if v == "" {
		return false, nil
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return false, &service.BadRequestError{Message: name + " must be a boolean"}
	}
	return b, nil
}

// listData: ?q=&includeDeleted=&page=&pageSize=&sort=&filter.<項目>=値
func (s *Server) listData(w http.ResponseWriter, r *http.Request) {
	q := repository.ListQuery{Q: r.URL.Query().Get("q"), Sort: r.URL.Query().Get("sort")}
	var err error
	if q.Page, err = intParam(r, "page"); err != nil {
		s.fail(w, r, err)
		return
	}
	if q.PageSize, err = intParam(r, "pageSize"); err != nil {
		s.fail(w, r, err)
		return
	}
	if q.IncludeDeleted, err = boolParam(r, "includeDeleted"); err != nil {
		s.fail(w, r, err)
		return
	}
	for k, v := range r.URL.Query() {
		if len(k) > 7 && k[:7] == "filter." && len(v) > 0 {
			if q.Filters == nil {
				q.Filters = map[string]string{}
			}
			q.Filters[k[7:]] = v[0]
		}
	}
	page, err := s.Data.List(r.Context(), r.PathValue("resource"), q)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, page)
}

type valuesBody struct {
	Values map[string]any `json:"values"`
}

func (s *Server) createData(w http.ResponseWriter, r *http.Request) {
	var b valuesBody
	if err := decodeBody(w, r, &b); err != nil {
		s.fail(w, r, err)
		return
	}
	rec, err := s.Data.Create(r.Context(), r.PathValue("resource"), b.Values)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, rec)
}

func (s *Server) getData(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	incl, err := boolParam(r, "includeDeleted")
	if err != nil {
		s.fail(w, r, err)
		return
	}
	rec, err := s.Data.Get(r.Context(), r.PathValue("resource"), id, incl)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) updateData(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var b valuesBody
	if err := decodeBody(w, r, &b); err != nil {
		s.fail(w, r, err)
		return
	}
	rec, err := s.Data.Update(r.Context(), r.PathValue("resource"), id, b.Values)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (s *Server) deleteData(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := s.Data.Delete(r.Context(), r.PathValue("resource"), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---- ステージング ----

type stagingDTO struct {
	ID               uint64          `json:"id"`
	JobID            string          `json:"jobId"`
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
		ID: m.ID, JobID: m.JobID, Resource: m.Resource, Operation: m.Operation, TargetID: m.TargetID,
		Extracted: raw(&ex), Corrected: raw(m.Corrected), Payload: json.RawMessage(m.Payload()),
		ValidationErrors: raw(m.ValidationErrors), Status: m.Status, RejectReason: m.RejectReason,
		ReviewedBy: m.ReviewedByEmail, ReviewedAt: m.ReviewedAt, AppliedID: m.AppliedID, CreatedAt: m.CreatedAt,
	}
}

func (s *Server) listStaging(w http.ResponseWriter, r *http.Request) {
	q := repository.StagingQuery{
		Status: r.URL.Query().Get("status"), Resource: r.URL.Query().Get("resource"), JobID: r.URL.Query().Get("jobId"),
	}
	var err error
	if q.Page, err = intParam(r, "page"); err != nil {
		s.fail(w, r, err)
		return
	}
	if q.PageSize, err = intParam(r, "pageSize"); err != nil {
		s.fail(w, r, err)
		return
	}
	page, err := s.Staging.List(r.Context(), q)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := service.Page[stagingDTO]{Items: make([]stagingDTO, 0, len(page.Items)), Total: page.Total, Page: page.Page, PageSize: page.PageSize}
	for _, it := range page.Items {
		out.Items = append(out.Items, toStagingDTO(it))
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) getStaging(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	it, err := s.Staging.Get(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toStagingDTO(*it))
}

func (s *Server) approveStaging(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	it, err := s.Staging.Approve(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toStagingDTO(*it))
}

func (s *Server) rejectStaging(w http.ResponseWriter, r *http.Request) {
	id, err := pathID(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	var b struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength != 0 {
		if err := decodeBody(w, r, &b); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	it, err := s.Staging.Reject(r.Context(), id, b.Reason)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toStagingDTO(*it))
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

func (s *Server) listAudit(w http.ResponseWriter, r *http.Request) {
	qs := r.URL.Query()
	q := repository.AuditQuery{Table: qs.Get("table"), Operation: qs.Get("operation"), Actor: qs.Get("actor")}
	var err error
	if q.Page, err = intParam(r, "page"); err != nil {
		s.fail(w, r, err)
		return
	}
	if q.PageSize, err = intParam(r, "pageSize"); err != nil {
		s.fail(w, r, err)
		return
	}
	for name, dst := range map[string]**time.Time{"from": &q.From, "to": &q.To} {
		if v := qs.Get(name); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				s.fail(w, r, &service.BadRequestError{Message: name + " must be RFC3339"})
				return
			}
			*dst = &t
		}
	}
	page, err := s.Audit.List(r.Context(), q)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := service.Page[auditDTO]{Items: make([]auditDTO, 0, len(page.Items)), Total: page.Total, Page: page.Page, PageSize: page.PageSize}
	for _, a := range page.Items {
		out.Items = append(out.Items, auditDTO{ID: a.ID, At: a.At.UTC(), Actor: a.ActorEmail, ActorSub: a.ActorSub,
			Table: a.Table, PrimaryKey: a.PrimaryKey, Operation: a.Operation, StagingID: a.StagingID})
	}
	writeJSON(w, http.StatusOK, out)
}
