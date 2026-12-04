# マイグレーションと ArgoCD デプロイ

方針は [ADR-0007](adr/0007-migration-policy.md)。ここは運用手順。

| 対象 | 正の置き場 | 適用 |
|---|---|---|
| MH-API 本体のスキーマ | MH-API リポジトリの `db/migrations` | MH-API の PreSync Job（このリポジトリは触らない） |
| 管理画面専用スキーマ（ステージング・監査・メディア・ヘルス履歴） | このリポジトリの `migrations/*.sql` | このリポジトリの `cmd/migrate`（ArgoCD PreSync の Job） |
| Read / Write ユーザーと権限 | `migrations/grants.sql.tmpl` | 管理者が手で実行（マイグレーションに入れない） |
| テスト・ローカルの MH-API テーブル | `internal/model` → GORM `AutoMigrate`（`internal/testdb`） | `go test` / `make dev-db`（本番には実行しない） |

MH-API 本体のしくみ（`github.com/o-ga09/MH-API`）: `cmd/migration/main.go`、[sql-migrate](https://github.com/rubenv/sql-migrate)、`-command up|down|new|status|seed`、`DATABASE_URL`、`db/migrations/*.sql`（`-- +migrate Up / Down`）、履歴テーブルは既定の `gorp_migrations`。Dockerfile のマルチステージで `./migrate` を API のイメージに入れ、infra の `manifests/mh-api/migration-job.yaml`（PreSync）が `./migrate -command up` を実行する。このリポジトリはこれに揃えた。

## 管理画面専用スキーマのマイグレーション

- ファイル: `migrations/<YYYYMMDDHHMMSS>_<name>.sql`。`-- +migrate Up` / `-- +migrate Down` を書く。テーブル名は修飾しない（接続先の DB が管理画面専用スキーマ）。MySQL の DDL は暗黙コミットでロールバックできないため、`IF NOT EXISTS` / `IF EXISTS` で再実行できるようにする
- 新規作成: `make migrate-new name=add-foo`
- `DATABASE_URL` は管理画面専用スキーマへの接続: `user:pass@tcp(host:3306)/mh_admin?parseTime=true`。DB 名が管理画面専用スキーマで、`up` のときだけ `CREATE DATABASE IF NOT EXISTS` する（CREATE 権限が要る）。履歴テーブルは MH-API 本体と同じ設定（sql-migrate の既定の `gorp_migrations`）。管理画面専用スキーマは別スキーマなので、履歴はそのスキーマ内に作られ、MH-API 本体の履歴とは物理的に混ざらない。別スキーマ前提（MH-API 本体と同じ DB には置かない）。`CREATE DATABASE` は MH-API の `cmd/migration` にない処理で、初回デプロイでスキーマを手で作らなくて済むようにするため（`main.go` 内の数行。DB 名は識別子として検証する）。`cmd/migrate` は sql-migrate を直接呼ぶ（間にラッパーのパッケージを置かない）
- 実行: `./migrate -command up | down | status | new`（MH-API の `cmd/migration` と同じ範囲。`down` は MH-API と同じく全て戻す。本番では `down` を実行しない。`status` は適用済みを出す）
- SQL は `migrations` パッケージの embed でバイナリに入るため、実行時に SQL ファイルは不要

ローカルでの確認:

```sh
docker compose up -d
export DATABASE_URL='root:root@tcp(127.0.0.1:33306)/mh_admin_local?parseTime=true'
make migrate-up && make migrate-status
```

## GRANT の運用手順（マイグレーションに入れない）

Read / Write ユーザーの作成と権限付与はパスワードを含むため、Git にも Job にも入れない。管理者が一度実行する（再実行しても安全。`ALTER USER` でパスワードを更新できる）。

1. `migrations/grants.sql.tmpl` を手元にコピーし、`__DB__`（MH-API の DB 名）、`__ADMIN_DB__`、`__READ_USER__` / `__READ_PASSWORD__`、`__WRITE_USER__` / `__WRITE_PASSWORD__`、`__HOST__` を置換する（パスワードはコマンドラインやシェル履歴に残さない）
2. **管理画面専用スキーマが先に必要**（GRANT の対象。`./migrate -command up` の後に実行する）
3. DDL・GRANT 権限のあるユーザーで `mysql` に流す。置換後のファイルは使ったら消す
4. Read / Write の資格情報は、Vercel などアプリ側の環境変数（`.env.example` の `DB_READ_*` / `DB_WRITE_*`）にだけ置く

## infra への追加手順（オーナーが行う）

**マニフェストの実体は infra リポジトリだけにある**（このリポジトリには置かない。二重管理しない）。正は infra の PR [#25](https://github.com/o-ga09/infra/pull/25)（ドラフト）の `apps/mh-api-admin.yaml`（Application）と `manifests/mh-api-admin/`（`namespace.yaml`、`migration-job.yaml`。PreSync、container 名 `migration`、`./migrate -command up`、`DATABASE_URL` は SealedSecret、リソース制限は MH-API と同じ）。infra（`github.com/o-ga09/infra`）は `main` に入ると ArgoCD が本番へ自動反映するため、**PR を作ってオーナーがレビュー・マージする**。このリポジトリから infra へ直接 push しない。

1. アプリのイメージをビルドして push する（`make docker-build` 相当: `docker build --platform linux/amd64 -t ghcr.io/o-ga09/mh-api-admin-migration:<sha> --target deploy-migration .`）。レジストリは **GitHub Container Registry（Public）**: `ghcr.io/o-ga09/mh-api-admin-migration:<sha>`。`.github/workflows/migration-image.yml` が main への push でビルド・push する（初回 push 後、パッケージの可視性を Public にする）
2. 管理画面専用スキーマ・DDL ユーザー（スキーマの作成・変更ができる）を、MySQL 側で用意する
3. `DATABASE_URL` の SealedSecret を、新しい namespace `mh-api-admin` に作る（kubeseal はオーナーが実行。infra の `.claude/skills/manage-sealed-secrets` の手順。値は Git に入れない）:

   ```sh
   kubectl -n mh-api-admin create secret generic mh-api-admin-secret \
     --from-literal=DATABASE_URL="$DATABASE_URL" --dry-run=client -o yaml \
     | kubeseal --format yaml --controller-name=sealed-secrets --controller-namespace=kube-system \
     > manifests/mh-api-admin/sealed-secret.yaml
   ```

   image は Public の GHCR なので pull secret（`gar-secret`）は不要
4. infra の PR #25 に `sealed-secret.yaml` を足し、image を実在する sha に更新して、ドラフトを解除してマージする（`apps/mh-api-admin.yaml` と `manifests/mh-api-admin/` は PR #25 にある）
5. `kubectl apply -f apps/mh-api-admin.yaml` で ArgoCD に登録する（オーナー）

### アプリ CI が image を更新する契約

infra の `.claude/rules/ci-contracts.md` のとおり、アプリの CI は Job の container を **名前**で特定して `.image` だけを書き換える。**container 名 `migration` を変えない**（変えると、次のビルドで更新先が見つからず、デプロイは成功して見えるのに image が更新されない）。

```sh
# アプリ CI（イメージの push の後、infra を checkout した状態）
yq -i '(select(.kind == "Job") | .spec.template.spec.containers[] | select(.name == "migration") | .image) = strenv(IMAGE)' \
  manifests/mh-api-admin/migration-job.yaml
```

MH-API 本体の CI（`deploy.yml`）は現状、`sed` で `…/mh-api:<tag>` の文字列を置換している。どちらの方式でも、更新対象はこの Job の image だけ。このリポジトリの CI（`.github/workflows/migration-image.yml`）は、GHCR に push した後、上の `yq` で infra の `migration-job.yaml` の image を更新する **PR を infra に作る**（直接 push しない。Secret `GH_PAT`: infra への push と PR 作成ができる PAT。未設定なら更新をスキップ。infra に `migration-job.yaml` がまだ無い間もスキップ）。

## 未確認事項

- イメージのビルド（`docker build`）: このリポジトリの検証環境には docker がなく、未確認（`go build ./cmd/migrate` とテストは確認済み）
- infra の ArgoCD 上での実行（PreSync の Job、SealedSecret）: クラスタには接続していないため未確認
