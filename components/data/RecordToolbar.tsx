import { Filter } from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Checkbox, SearchInput, Select } from "@/components/ui/Form";
import type { FieldDef } from "@/lib/domain/types";
import styles from "./RecordToolbar.module.css";

interface Props {
  label: string;
  clearHref: string;
  q: string;
  includeDeleted: boolean;
  selectFields: readonly FieldDef[];
  /** select フィルタの現在値（キー = カラム名） */
  selected: Record<string, string>;
  hasFilter: boolean;
}

/** 一覧の検索・フィルタ。GET フォームなので JS なしでも動く */
export function RecordToolbar({ label, clearHref, q, includeDeleted, selectFields, selected, hasFilter }: Props) {
  return (
    <form method="get" className={styles.bar} role="search" aria-label={`${label}を絞り込む`}>
      <SearchInput name="q" defaultValue={q} placeholder={`${label}を検索`} />
      {selectFields.map((f) => (
        <label key={f.key} className={styles.filter}>
          <span className={styles.filterLabel}>{f.label}</span>
          <Select name={`f_${f.key}`} defaultValue={selected[f.key] ?? ""}>
            <option value="">すべて</option>
            {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
          </Select>
        </label>
      ))}
      <label className={styles.check}>
        <Checkbox name="deleted" value="1" defaultChecked={includeDeleted} />
        削除済みを含める
      </label>
      <Button type="submit" variant="small" leadingIcon={<Filter size={14} />}>絞り込む</Button>
      {hasFilter ? <ButtonLink variant="ghost" size="sm" href={clearHref}>クリア</ButtonLink> : null}
    </form>
  );
}
