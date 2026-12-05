// Package media は素材（画像・動画）の R2 への署名付き URL の発行とメタデータの保存を扱う（ADR-0005）。
// バケットは非公開で、アップロード（PUT）も閲覧（GET）も署名付き URL だけで行う。
// キーはサーバーが作る（<種別>s/<yyyy>/<mm>/<dd>/<uuid>.<拡張子>）。ユーザー入力（ファイル名）はキーに使わない。
package media

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"path"
	"strings"
	"time"
	"unicode"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

// 種別ごとに許可する content-type と、その拡張子。
var allowed = map[string]map[string][]string{
	model.MediaImage: {
		"image/png":  {"png"},
		"image/jpeg": {"jpg", "jpeg"},
		"image/webp": {"webp"},
		"image/gif":  {"gif"},
	},
	model.MediaVideo: {
		"video/mp4":       {"mp4"},
		"video/webm":      {"webm"},
		"video/quicktime": {"mov"},
	},
}

// maxFilenameRunes はファイル名（表示用）の最大文字数。
const maxFilenameRunes = 255

// Options は有効期限とサイズの上限。
type Options struct {
	UploadExpiry time.Duration
	ViewExpiry   time.Duration
	MaxBytes     map[string]int64 // 種別 → 最大バイト数
}

type Service struct {
	Conns     *db.Conns
	Repo      repository.Media
	Presigner Presigner // nil なら（R2 未設定）ErrUnavailable
	Opts      Options

	now   func() time.Time
	newID func() string
}

// New は時刻と ID の生成を本物にした Service を返す。テストでは Now / NewID を差し替える。
func New(conns *db.Conns, repo repository.Media, p Presigner, opts Options) *Service {
	return &Service{Conns: conns, Repo: repo, Presigner: p, Opts: opts}
}

// SetClock はテスト用に、時刻と ID の生成を差し替える。
func (s *Service) SetClock(now func() time.Time, newID func() string) { s.now, s.newID = now, newID }

// UploadRequest は署名付き URL（PUT）の発行を求める入力。
type UploadRequest struct {
	Kind        string
	Filename    string
	ContentType string
	Size        int64
}

// Upload は発行した PUT 用の署名付き URL。クライアントは Headers を付けて、Size バイトの本体を PUT する。
type Upload struct {
	Asset     *model.MediaAsset
	URL       string
	Headers   map[string]string
	ExpiresAt time.Time
}

// View は発行した GET 用の署名付き URL。
type View struct {
	Asset     *model.MediaAsset
	URL       string
	ExpiresAt time.Time
}

// IssueUpload は入力を検証し、キーを作ってメタデータを保存し、PUT 用の署名付き URL を返す。
func (s *Service) IssueUpload(ctx context.Context, req UploadRequest) (*Upload, error) {
	if s.Presigner == nil {
		return nil, service.ErrUnavailable
	}
	actor, ok := audit.ActorFrom(ctx)
	if !ok {
		return nil, service.ErrNoActor
	}
	if err := s.validate(req); err != nil {
		return nil, err
	}
	now := s.clock()
	key := objectKey(req.Kind, now, s.id(), extFor(req.Kind, req.ContentType))

	url, headers, err := s.Presigner.PresignPut(ctx, key, req.ContentType, req.Size, s.Opts.UploadExpiry)
	if err != nil {
		return nil, err
	}
	asset := &model.MediaAsset{
		Kind: req.Kind, ObjectKey: key, Filename: req.Filename, ContentType: req.ContentType,
		SizeBytes: req.Size, CreatedByEmail: actor.Email,
	}
	if err := s.Repo.Create(s.Conns.Write.WithContext(ctx), asset); err != nil {
		return nil, err
	}
	return &Upload{Asset: asset, URL: url, Headers: headers, ExpiresAt: now.Add(s.Opts.UploadExpiry)}, nil
}

// IssueView は素材のメタデータを引き、GET 用の署名付き URL を返す。
func (s *Service) IssueView(ctx context.Context, id uint64) (*View, error) {
	if s.Presigner == nil {
		return nil, service.ErrUnavailable
	}
	asset, err := s.Repo.Get(s.Conns.Read.WithContext(ctx), id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, service.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	url, err := s.Presigner.PresignGet(ctx, asset.ObjectKey, s.Opts.ViewExpiry)
	if err != nil {
		return nil, err
	}
	return &View{Asset: asset, URL: url, ExpiresAt: s.clock().Add(s.Opts.ViewExpiry)}, nil
}

func (s *Service) validate(r UploadRequest) error {
	types, ok := allowed[r.Kind]
	if !ok {
		return invalid("kind", "image または video を指定してください")
	}
	exts, ok := types[r.ContentType]
	if !ok {
		return invalid("contentType", "この種別で許可されていない content-type です")
	}
	name := r.Filename
	switch {
	case strings.TrimSpace(name) == "":
		return invalid("filename", "必須です")
	case len([]rune(name)) > maxFilenameRunes:
		return invalid("filename", "255 文字以内で入力してください")
	case strings.ContainsAny(name, `/\`) || strings.IndexFunc(name, unicode.IsControl) >= 0:
		return invalid("filename", "パス区切りや制御文字は使えません")
	}
	ext := strings.TrimPrefix(strings.ToLower(path.Ext(name)), ".")
	if !contains(exts, ext) {
		return invalid("filename", "拡張子が content-type と一致しません（"+strings.Join(exts, " / ")+"）")
	}
	max := s.Opts.MaxBytes[r.Kind]
	if r.Size <= 0 {
		return invalid("size", "1 以上で入力してください")
	}
	if max > 0 && r.Size > max {
		return invalid("size", fmt.Sprintf("%d バイト以下で入力してください", max))
	}
	return nil
}

func invalid(field, msg string) *service.ValidationError {
	return &service.ValidationError{Fields: []model.FieldError{{Field: field, Message: msg}}}
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// extFor は content-type に対応する拡張子（先頭の候補）。ファイル名の拡張子は使わない。
func extFor(kind, contentType string) string { return allowed[kind][contentType][0] }

// objectKey は <種別>s/<yyyy>/<mm>/<dd>/<id>.<ext>（UTC の日付）。
func objectKey(kind string, t time.Time, id, ext string) string {
	return fmt.Sprintf("%ss/%s/%s.%s", kind, t.UTC().Format("2006/01/02"), id, ext)
}

func (s *Service) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

func (s *Service) id() string {
	if s.newID != nil {
		return s.newID()
	}
	return uuidV4()
}

// uuidV4 は乱数（crypto/rand）による UUID v4。
func uuidV4() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err) // crypto/rand は失敗しない前提
	}
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

// List は素材のメタデータを新しい順に返す（R2 には接続しない）。kind が空なら全種別。
func (s *Service) List(ctx context.Context, q repository.MediaQuery) (*service.Page[model.MediaAsset], error) {
	if q.Kind != "" && q.Kind != model.MediaImage && q.Kind != model.MediaVideo {
		return nil, &service.BadRequestError{Message: "invalid kind"}
	}
	rows, total, err := s.Repo.List(s.Conns.Read.WithContext(ctx), q)
	if err != nil {
		return nil, err
	}
	page, size := q.Page, q.PageSize
	if page < 1 {
		page = 1
	}
	if size < 1 {
		size = repository.DefaultPageSize
	}
	if size > repository.MaxPageSize {
		size = repository.MaxPageSize
	}
	return &service.Page[model.MediaAsset]{Items: rows, Total: total, Page: page, PageSize: size}, nil
}
