package httpapi_test

import (
	"context"

	"github.com/o-ga09/mh-api-admin/internal/audit"
)

func ctxWith() context.Context {
	return audit.WithActor(context.Background(), audit.Actor{Sub: "sub-owner", Email: "owner@example.com"})
}
