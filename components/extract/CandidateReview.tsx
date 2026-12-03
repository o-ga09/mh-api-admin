"use client";

import { Check, Save, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { StatusBadge } from "@/components/ui/Status";
import { Notice } from "@/components/ui/States";
import type { FieldDef, StagingItem, StagingStatus } from "@/lib/data/types";
import { STAGING_STATUS, VALIDATION } from "@/lib/status";
import styles from "./CandidateReview.module.css";

interface Props {
  item: StagingItem;
  fields: readonly FieldDef[];
  nameKey: string;
}

/** 抽出候補 1 件の確認・修正・承認・却下 */
export function CandidateReview({ item, fields, nameKey }: Props) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, item.payload[f.key] === null || item.payload[f.key] === undefined ? "" : String(item.payload[f.key])])));
  const [status, setStatus] = useState<StagingStatus>(item.status);
  const [dialog, setDialog] = useState<null | "approve" | "reject">(null);
  const [saved, setSaved] = useState(false);
  const missing = fields.filter((f) => f.required && !(values[f.key] ?? "").trim());
  const v = VALIDATION[missing.length ? "error" : item.validation.level === "error" ? "ok" : item.validation.level];
  const decided = status !== "pending";

  return (
    <Card>
      <div className={styles.candHead}>
        <h3 className={styles.candTitle}>{values[nameKey] || item.label}</h3>
        <StatusBadge status={v.kind} label={v.label} />
        <StatusBadge status={STAGING_STATUS[status].kind} label={STAGING_STATUS[status].label} />
      </div>
      {item.validation.messages.length || missing.length ? (
        <ul className={styles.msgs}>
          {missing.map((f) => <li key={f.key}>{f.label}は必須です</li>)}
          {item.validation.level !== "error" ? item.validation.messages.map((m) => <li key={m}>{m}</li>) : null}
        </ul>
      ) : null}
      <div className={styles.grid}>
        {fields.map((f) => {
          const id = `${item.id}-${f.key}`;
          const common = { id, value: values[f.key] ?? "", disabled: decided, invalid: Boolean(f.required && !(values[f.key] ?? "").trim()), onChange: (e: { target: { value: string } }) => { setSaved(false); setValues((s) => ({ ...s, [f.key]: e.target.value })); } };
          return (
            <div key={f.key} className={f.type === "textarea" ? styles.full : undefined}>
              <Field label={f.label} htmlFor={id} required={f.required}>
                {f.type === "textarea" ? <Textarea rows={3} {...common} /> : f.type === "select" ? (
                  <Select {...common}><option value="">未設定</option>{f.options?.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
                ) : <Input {...common} />}
              </Field>
            </div>
          );
        })}
      </div>
      {saved ? <div style={{ marginTop: "0.75rem" }}><Notice tone="success">修正を保存しました（モック）。</Notice></div> : null}
      <div className={styles.actions}>
        <Button variant="secondary" size="sm" leadingIcon={<Save size={14} />} disabled={decided} onClick={() => setSaved(true)}>修正を保存</Button>
        <Button variant="brand" size="sm" leadingIcon={<Check size={14} />} disabled={decided || missing.length > 0} onClick={() => setDialog("approve")}>承認</Button>
        <Button variant="danger" size="sm" leadingIcon={<X size={14} />} disabled={decided} onClick={() => setDialog("reject")}>却下</Button>
      </div>
      <ConfirmDialog open={dialog === "approve"} onCancel={() => setDialog(null)} onConfirm={() => { setStatus("approved"); setDialog(null); }} title="この候補を承認します" description="承認すると反映待ちになります。本番 DB への登録は「承認待ち」画面の反映操作で行います。" confirmLabel="承認する" />
      <ConfirmDialog open={dialog === "reject"} onCancel={() => setDialog(null)} onConfirm={() => { setStatus("rejected"); setDialog(null); }} tone="danger" title="この候補を却下しますか？" description="却下した候補は本番 DB に登録されません。" confirmLabel="却下する" />
    </Card>
  );
}
