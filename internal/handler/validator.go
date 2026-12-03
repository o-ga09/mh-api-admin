package handler

import (
	"errors"
	"reflect"
	"strings"

	"github.com/go-playground/validator/v10"

	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

var validate = func() *validator.Validate {
	v := validator.New(validator.WithRequiredStructEnabled())
	// エラーの項目名は、リクエスト上の名前（query / param / json のタグ）にする
	v.RegisterTagNameFunc(func(f reflect.StructField) string {
		for _, key := range []string{"query", "param", "json"} {
			if name, _, _ := strings.Cut(f.Tag.Get(key), ","); name != "" && name != "-" {
				return name
			}
		}
		return f.Name
	})
	return v
}()

// Validator は echo.Validator の実装（go-playground/validator）。
// 失敗したら、項目ごとのメッセージを持つ service.ValidationError（422）を返す。
type Validator struct{}

func (Validator) Validate(i any) error {
	err := validate.Struct(i)
	if err == nil {
		return nil
	}
	var verrs validator.ValidationErrors
	if !errors.As(err, &verrs) {
		return err
	}
	out := make([]model.FieldError, 0, len(verrs))
	for _, fe := range verrs {
		out = append(out, model.FieldError{Field: fe.Field(), Message: describe(fe)})
	}
	return &service.ValidationError{Fields: out}
}

func describe(fe validator.FieldError) string {
	switch fe.Tag() {
	case "gte", "min":
		return fe.Param() + " 以上で入力してください"
	case "gt":
		return fe.Param() + " より大きい値で入力してください"
	case "lte", "max":
		return fe.Param() + " 以下で入力してください"
	case "oneof":
		return "次のいずれかで入力してください: " + strings.ReplaceAll(fe.Param(), " ", ", ")
	case "required":
		return "必須です"
	}
	return "値が不正です"
}
