"use client";

import { Pencil, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { Notice } from "@/components/ui/States";
import { userErrorText, type UserError } from "@/lib/api/errors";
import { useCreateRecord, useDeleteRecord, useUpdateRecord } from "@/lib/queries/data";
import { userError } from "@/lib/queries/error";
import type { FieldDef, FieldValue, TableKey } from "@/lib/domain/types";
import { toPayload, toText, validate } from "@/lib/domain/form";
import styles from "./RecordForm.module.css";

interface Props {
  tableKey: string;
  fields: readonly FieldDef[];
  initial: Record<string, FieldValue>;
  mode: "create" | "edit";
  /** 編集する行の id（edit のとき） */
  recordId?: number;
  /** 削除の確認文に出す値（業務 ID） */
  confirmKey: string;
  deleted: boolean;
  fill?: FillBinding;
}

type Banner = { tone: "success" | "info" | "danger"; text: string };

/**
 * 素材からの読み取りで欄が埋まる登録（create）。値は親が持ち、保存は直接の作成ではなく、承認待ち（ステージング）への保存になる。
 * 読み取り中は保存できない。
 */
export interface FillBinding {
  values: Record<string, string>;
  onValueChange: (key: string, value: string) => void;
  /** 直近に値が入った欄（ハイライト） */
  liveKey: string | null;
  /** 読み取りの途中（保存できない） */
  reading: boolean;
  onSave: (payload: Record<string, FieldValue>) => Promise<void>;
}

export function RecordForm({ tableKey, fields, initial, mode, recordId, confirmKey, deleted, fill }: Props) {
  const router = useRouter();
  const create = useCreateRecord(tableKey as TableKey);
  const update = useUpdateRecord(tableKey as TableKey, recordId ?? 0);
  const remove = useDeleteRecord(tableKey as TableKey, recordId ?? 0);
  const [baseline, setBaseline] = useState(initial);
  const [ownValues, setOwnValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, toText(initial[f.key])])));
  const values = fill ? fill.values : ownValues;
  const setValue = (key: string, value: string) => (fill ? fill.onValueChange(key, value) : setOwnValues((v) => ({ ...v, [key]: value })));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<null | "diff" | "delete">(null);
  const [result, setResult] = useState<null | Banner>(null);
  const busy = create.isPending || update.isPending || remove.isPending || saving;

  const changes = fields
    .map((f) => ({ f, before: toText(baseline[f.key]), after: values[f.key] ?? "" }))
    .filter((c) => (mode === "create" ? c.after !== "" : c.before !== c.after));

  const reset = () => {
    setOwnValues(Object.fromEntries(fields.map((f) => [f.key, toText(baseline[f.key])])));
    setErrors({});
    setResult(null);
  };

  function focusFirst(next: Record<string, string>) {
    const firstKey = fields.find((f) => next[f.key])?.key;
    if (firstKey) document.getElementById(`f-${firstKey}`)?.focus();
    return Boolean(firstKey);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    const next = validate(fields, values);
    setErrors(next);
    if (focusFirst(next)) return;
    if (mode === "edit" && changes.length === 0) {
      setResult({ tone: "info", text: "変更はありません。" });
      return;
    }
    setDialog("diff");
  }

  /** API のエラーを、項目別メッセージと通知帯に出す（422 は項目ごと、それ以外は通知帯のみ） */
  function showError(error: UserError) {
    setDialog(null);
    const known = Object.fromEntries(Object.entries(error.fields ?? {}).filter(([k]) => fields.some((f) => f.key === k)));
    setErrors(known);
    setResult({ tone: "danger", text: userErrorText(error) });
    focusFirst(known);
  }

  async function save() {
    if (busy) return;
    const payload = toPayload(fields, values, mode === "create" ? {} : baseline, mode);
    try {
      if (fill) {
        setSaving(true);
        await fill.onSave(payload);
        setDialog(null);
        setErrors({});
        setResult({ tone: "success", text: "承認待ちに保存しました。承認するまで本番データには反映されません。" });
        return;
      }
      if (mode === "create") {
        const created = await create.mutateAsync(payload);
        router.push(`/data/${tableKey}/${created.id}`);
        return;
      }
      await update.mutateAsync(payload);
      setDialog(null);
      setErrors({});
      setBaseline({ ...baseline, ...payload });
      setResult({ tone: "success", text: "変更を保存しました" });
    } catch (e) {
      showError(userError(e));
    } finally {
      setSaving(false);
    }
  }

  async function removeRecord() {
    if (busy) return;
    try {
      await remove.mutateAsync();
      router.push(`/data/${tableKey}`);
    } catch (e) {
      showError(userError(e));
    }
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      {deleted ? <Notice tone="warning" title="論理削除済みのデータです">MH-API の参照 API には出ません。内容の確認のみ行えます。</Notice> : null}
      {result ? <Notice tone={result.tone}>{result.text}</Notice> : null}

      <div className={styles.grid}>
        {fields.map((f) => {
          const id = `f-${f.key}`;
          const common = { id, name: f.key, value: values[f.key] ?? "", invalid: Boolean(errors[f.key]), disabled: deleted, onChange: (e: { target: { value: string } }) => setValue(f.key, e.target.value), "aria-describedby": errors[f.key] ? `${id}-error` : undefined };
          // 選択肢にない既存の値（本番データは自由な文字列）は、消えないよう選択肢に足す
          const current = values[f.key] ?? "";
          const options = f.options && current && !f.options.includes(current) ? [...f.options, current] : f.options;
          return (
            <div key={f.key} className={f.type === "textarea" ? styles.full : undefined} data-live={fill?.liveKey === f.key || undefined}>
              <Field label={f.label} htmlFor={id} required={f.required} help={f.help} error={errors[f.key]}>
                {f.type === "textarea" ? (
                  <Textarea {...common} />
                ) : f.type === "select" ? (
                  <Select {...common}>
                    <option value="">未設定</option>
                    {options?.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </Select>
                ) : (
                  <Input {...common} inputMode={f.type === "number" ? "numeric" : undefined} />
                )}
              </Field>
            </div>
          );
        })}
      </div>

      <div className={styles.actions}>
        <Button type="submit" variant="brand" leadingIcon={mode === "create" ? <Save size={16} /> : <Pencil size={16} />} disabled={deleted || busy || fill?.reading}>
          {fill ? (fill.reading ? "読み取り中は保存できません" : "内容を確認して承認待ちに保存") : mode === "create" ? "内容を確認して作成" : "差分を確認して保存"}
        </Button>
        {fill ? null : (
          <Button variant="secondary" onClick={reset} disabled={busy}>
            元に戻す
          </Button>
        )}
        <Link href={`/data/${tableKey}`} className={styles.meta}>一覧へ戻る</Link>
        <span className={styles.spacer} />
        {mode === "edit" && !deleted ? (
          <Button variant="danger" leadingIcon={<Trash2 size={16} />} disabled={busy} onClick={() => setDialog("delete")}>削除</Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={dialog === "diff"}
        busy={busy}
        onCancel={() => setDialog(null)}
        onConfirm={save}
        title={fill ? "この内容で承認待ちに保存します" : mode === "create" ? "この内容で作成します" : "次の変更を保存します"}
        description={fill ? "承認するまで本番データは変わりません。内容を確認してください。" : "本番データを書き換えます。内容を確認してください。"}
        confirmLabel={fill ? "承認待ちに保存する" : mode === "create" ? "作成する" : "保存する"}
      >
        <table className={styles.diff}>
          <thead>
            <tr><th scope="col">項目</th><th scope="col">変更前</th><th scope="col">変更後</th></tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.f.key}>
                <th scope="row">{c.f.label}</th>
                <td className={styles.before}>{c.before || "（空）"}</td>
                <td className={styles.after}>{c.after || "（空）"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "delete"} busy={busy} onCancel={() => setDialog(null)} onConfirm={removeRecord} tone="danger" title="このデータを削除しますか？" description={`「${confirmKey}」に削除日時（deleted_at）を設定します。行は残り、MH-API の参照 API には出なくなります。`} confirmLabel="論理削除する" />
    </form>
  );
}
