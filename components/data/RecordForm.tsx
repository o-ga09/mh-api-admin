"use client";

import { Pencil, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { Notice } from "@/components/ui/States";
import type { FieldDef, FieldValue } from "@/lib/data/types";
import styles from "./RecordForm.module.css";

interface Props {
  tableKey: string;
  tableLabel: string;
  fields: readonly FieldDef[];
  initial: Record<string, FieldValue>;
  mode: "create" | "edit";
  /** 物理削除の確認で入力させる値（業務 ID） */
  confirmKey: string;
  deleted: boolean;
}

const toText = (v: FieldValue | undefined) => (v === null || v === undefined ? "" : String(v));

function validate(fields: readonly FieldDef[], values: Record<string, string>) {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const v = values[f.key] ?? "";
    if (f.required && v.trim() === "") errors[f.key] = `${f.label}は必須です`;
    else if (f.maxLength && v.length > f.maxLength) errors[f.key] = `${f.maxLength} 文字以内で入力してください（現在 ${v.length} 文字）`;
    else if (f.type === "number" && v !== "" && Number.isNaN(Number(v))) errors[f.key] = "数値で入力してください";
  }
  return errors;
}

export function RecordForm({ tableKey, tableLabel, fields, initial, mode, confirmKey, deleted }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, toText(initial[f.key])])));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<null | "diff" | "delete" | "purge">(null);
  const [result, setResult] = useState<null | { tone: "success" | "info"; text: string }>(null);
  const [purgeText, setPurgeText] = useState("");

  const changes = fields
    .map((f) => ({ f, before: toText(initial[f.key]), after: values[f.key] ?? "" }))
    .filter((c) => (mode === "create" ? c.after !== "" : c.before !== c.after));

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setResult(null);
    const next = validate(fields, values);
    setErrors(next);
    const firstKey = fields.find((f) => next[f.key])?.key;
    if (firstKey) {
      document.getElementById(`f-${firstKey}`)?.focus();
      return;
    }
    if (mode === "edit" && changes.length === 0) {
      setResult({ tone: "info", text: "変更はありません。" });
      return;
    }
    setDialog("diff");
  }

  const mockDone = (text: string) => {
    setDialog(null);
    setPurgeText("");
    setResult({ tone: "success", text: `${text}（モック: 実際には書き込んでいません）` });
  };

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate>
      {deleted ? <Notice tone="warning" title="論理削除済みのデータです">MH-API の参照 API には出ません。内容の確認のみ行えます。</Notice> : null}
      {result ? <Notice tone={result.tone}>{result.text}</Notice> : null}

      <div className={styles.grid}>
        {fields.map((f) => {
          const id = `f-${f.key}`;
          const common = { id, name: f.key, value: values[f.key] ?? "", invalid: Boolean(errors[f.key]), disabled: deleted, onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.key]: e.target.value })), "aria-describedby": errors[f.key] ? `${id}-error` : undefined };
          return (
            <div key={f.key} className={f.type === "textarea" ? styles.full : undefined}>
              <Field label={f.label} htmlFor={id} required={f.required} help={f.help} error={errors[f.key]}>
                {f.type === "textarea" ? (
                  <Textarea {...common} />
                ) : f.type === "select" ? (
                  <Select {...common}>
                    <option value="">未設定</option>
                    {f.options?.map((o) => (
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
        <Button type="submit" variant="brand" leadingIcon={mode === "create" ? <Save size={16} /> : <Pencil size={16} />} disabled={deleted}>
          {mode === "create" ? "内容を確認して作成" : "差分を確認して保存"}
        </Button>
        <Button variant="secondary" onClick={() => { setValues(Object.fromEntries(fields.map((f) => [f.key, toText(initial[f.key])]))); setErrors({}); setResult(null); }}>
          元に戻す
        </Button>
        <Link href={`/data/${tableKey}`} className={styles.meta}>一覧へ戻る</Link>
        <span className={styles.spacer} />
        {mode === "edit" && !deleted ? (
          <Button variant="danger" leadingIcon={<Trash2 size={16} />} onClick={() => setDialog("delete")}>削除</Button>
        ) : null}
        {mode === "edit" && deleted ? (
          <Button variant="danger" onClick={() => setDialog("purge")}>物理削除…</Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={dialog === "diff"}
        onCancel={() => setDialog(null)}
        onConfirm={() => mockDone(mode === "create" ? `${tableLabel}を作成しました` : "変更を保存しました")}
        title={mode === "create" ? "この内容で作成します" : "次の変更を保存します"}
        description="本番データを書き換えます。内容を確認してください。"
        confirmLabel={mode === "create" ? "作成する" : "保存する"}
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

      <ConfirmDialog open={dialog === "delete"} onCancel={() => setDialog(null)} onConfirm={() => mockDone("論理削除しました")} tone="danger" title="このデータを削除しますか？" description={`「${confirmKey}」に削除日時（deleted_at）を設定します。行は残り、MH-API の参照 API には出なくなります。`} confirmLabel="論理削除する" />

      <Dialog
        open={dialog === "purge"}
        onClose={() => { setDialog(null); setPurgeText(""); }}
        tone="danger"
        title="物理削除（元に戻せません）"
        description={`行そのものを削除します。続けるには「${confirmKey}」と入力してください。`}
        footer={
          <>
            <Button variant="secondary" onClick={() => { setDialog(null); setPurgeText(""); }}>キャンセル</Button>
            <Button variant="danger" disabled={purgeText !== confirmKey} onClick={() => mockDone("物理削除しました")}>完全に削除する</Button>
          </>
        }
      >
        <Field label="確認のため入力" htmlFor="purge-confirm">
          <Input id="purge-confirm" value={purgeText} onChange={(e) => setPurgeText(e.target.value)} autoComplete="off" />
        </Field>
      </Dialog>
    </form>
  );
}
