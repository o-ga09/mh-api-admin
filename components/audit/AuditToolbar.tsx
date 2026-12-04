import { Filter } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Select, SearchInput } from "@/components/ui/Form";
import type { TableDef } from "@/lib/domain/types";
import styles from "./AuditToolbar.module.css";

interface Props {
  tables: readonly TableDef[];
  table: string;
  operation: string;
  actor: string;
  hasFilter: boolean;
}

/** 監査ログの絞り込み（対象テーブル・操作・操作者）。GET フォームなので JS なしでも動く */
export function AuditToolbar({ tables, table, operation, actor, hasFilter }: Props) {
  return (
    <form method="get" className={styles.bar} role="search" aria-label="監査ログを絞り込む">
      <label className={styles.filter}>
        <span className={styles.filterLabel}>対象テーブル</span>
        <Select name="table" defaultValue={table}>
          <option value="">すべて</option>
          {tables.map((t) => <option key={t.key} value={t.key}>{t.label}（{t.key}）</option>)}
        </Select>
      </label>
      <label className={styles.filter}>
        <span className={styles.filterLabel}>操作</span>
        <Select name="operation" defaultValue={operation}>
          <option value="">すべて</option>
          <option value="create">作成</option>
          <option value="update">更新</option>
          <option value="delete">削除</option>
        </Select>
      </label>
      <SearchInput name="actor" label="操作者" defaultValue={actor} placeholder="操作者のメールアドレスまたは sub（完全一致）" />
      <Button type="submit" variant="small" leadingIcon={<Filter size={14} />}>絞り込む</Button>
      {hasFilter ? <ButtonLink variant="ghost" size="sm" href="/audit">クリア</ButtonLink> : null}
    </form>
  );
}
