GO ?= go

.PHONY: test lint dev-db

test:
	TEST_MYSQL_ADDR=$${TEST_MYSQL_ADDR:-127.0.0.1:33306} TEST_MYSQL_ROOT_PASSWORD=$${TEST_MYSQL_ROOT_PASSWORD:-root} $(GO) test ./internal/... ./migrations/...

lint:
	golangci-lint run ./internal/... ./migrations/...

# ローカルの MySQL（docker compose up -d）に、MH-API のテーブル（AutoMigrate）と管理画面専用スキーマを作る。ローカル専用。
dev-db:
	$(GO) run ./internal/testdb/cmd/devdb

