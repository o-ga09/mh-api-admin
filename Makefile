# DATABASE_URL は管理画面専用スキーマへの接続（DDL 権限のあるユーザー）。MH-API 本体の DB ではない。
#   例: DATABASE_URL='root:root@tcp(127.0.0.1:33306)/mh_admin_local?parseTime=true'
GO ?= go

.PHONY: test lint migrate-up migrate-down migrate-status migrate-new dev-db docker-build

test:
	TEST_MYSQL_ADDR=$${TEST_MYSQL_ADDR:-127.0.0.1:33306} TEST_MYSQL_ROOT_PASSWORD=$${TEST_MYSQL_ROOT_PASSWORD:-root} $(GO) test ./cmd/... ./internal/... ./migrations/...

lint:
	golangci-lint run ./cmd/... ./internal/... ./migrations/...

migrate-up:
	$(GO) run ./cmd/migrate -command up

migrate-down:
	$(GO) run ./cmd/migrate -command down -limit $${LIMIT:-1}

migrate-status:
	$(GO) run ./cmd/migrate -command status

# 新しいマイグレーションのひな形を migrations/ に作る: make migrate-new name=add-foo
migrate-new:
	$(GO) run ./cmd/migrate -command new -name $(name)

# ローカルの MySQL（docker compose up -d）に、MH-API のテーブル（AutoMigrate）と管理画面専用スキーマを作る。ローカル専用。
dev-db:
	$(GO) run ./internal/testdb/cmd/devdb

docker-build:
	docker build --platform linux/amd64 -t mh-api-admin-migration --target deploy-migration .
