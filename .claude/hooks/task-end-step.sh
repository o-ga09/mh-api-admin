#!/bin/bash
# Stop フック: 変更のあった領域だけ整形・静的解析を実行する。
# 失敗しても Claude をブロックしない（常に exit 0）。

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

if [ -n "$(git status --porcelain -- '*.go' 2>/dev/null)" ]; then
  (gofmt -l -w internal && go vet ./internal/... && golangci-lint run ./internal/...) >&2 || true
fi

if [ -n "$(git status --porcelain -- '*.ts' '*.tsx' '*.css' 2>/dev/null)" ]; then
  (npm run lint && npm run typecheck) >&2 || true
fi

exit 0
