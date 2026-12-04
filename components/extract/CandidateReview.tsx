"use client";

import { Check, X } from "lucide-react";
import { useState } from "react";
import { decideStagingAction } from "@/app/(admin)/staging/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { StatusBadge } from "@/components/ui/Status";
import { Notice } from "@/components/ui/States";
import { userErrorText } from "@/lib/api/errors";
import type { FieldDef, StagingStatus, StagingView } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { STAGING_STATUS, VALIDATION } from "@/lib/status";
import styles from "./CandidateReview.module.css";

interface Props {
  view: StagingView;
  fields: readonly FieldDef[];
}

const text = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/**
 * 抽出候補 1 件の確認・承認・却下。値は読み取り専用: 修正を保存する API（corrected の更新）はまだ無い。
 * 承認 = 検証を再実行して本番テーブルへ反映（pending → registered）。
 */
export function CandidateReview({ view, fields }: Props) {
  const { item, label, errors } = view;
  const [override, setOverride] = useState<StagingStatus | null>(null);
  const [dialog, setDialog] = useState<null | "approve" | "reject">(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<null | { tone: "success" | "danger"; text: string }>(null);
  const status = override ?? item.status;
  const decided = status !== "pending";
  const v = VALIDATION[errors.length ? "error" : "ok"];
  const errorOf = (key: string) => errors.find((e) => e.field === key)?.message;

  async function decide(action: "approve" | "reject") {
    if (busy) return;
    setBusy(true);
    try {
      const r = await decideStagingAction(action, [item.id], action === "reject" ? reason : undefined);
      setDialog(null);
      if (!r.ok) return setNotice({ tone: "danger", text: userErrorText(r.error) });
      const one = r.results[0];
      if (!one?.ok) return setNotice({ tone: "danger", text: one ? userErrorText(one.error) : "結果を取得できませんでした" });
      setOverride(action === "approve" ? "registered" : "rejected");
      setNotice({ tone: "success", text: `${action === "approve" ? "承認して本番に反映しました" : "却下しました"}${r.mock ? "（モック: 実際には書き込んでいません）" : ""}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className={styles.candHead}>
        <h3 className={styles.candTitle}>{label}</h3>
        <StatusBadge status={v.kind} label={v.label} />
        <StatusBadge status={STAGING_STATUS[status].kind} label={STAGING_STATUS[status].label} />
      </div>
      {errors.length ? (
        <ul className={styles.msgs}>
          {errors.map((e) => <li key={`${e.field}-${e.message}`}>{e.field}: {e.message}</li>)}
        </ul>
      ) : null}
      {item.rejectReason || item.reviewedBy ? <p className={styles.msgs}>{item.reviewedBy ? `${item.reviewedBy} ・ ${formatDateTime(item.reviewedAt)}` : null}{item.rejectReason ? ` ・ 却下の理由: ${item.rejectReason}` : null}</p> : null}
      <div className={styles.grid}>
        {fields.map((f) => {
          const id = `${item.id}-${f.key}`;
          const common = { id, value: text(item.payload[f.key]), readOnly: true, invalid: Boolean(errorOf(f.key)) };
          return (
            <div key={f.key} className={f.type === "textarea" ? styles.full : undefined}>
              <Field label={f.label} htmlFor={id} required={f.required} error={errorOf(f.key)}>
                {f.type === "textarea" ? <Textarea rows={3} {...common} /> : f.type === "select" ? (
                  <Select {...common} disabled><option value={common.value}>{common.value || "未設定"}</option></Select>
                ) : <Input {...common} />}
              </Field>
            </div>
          );
        })}
      </div>
      <div className={styles.saved}><Notice tone="info">修正を保存する API はまだありません。値は読み取り専用です。直す場合は、却下して抽出結果を登録し直してください。</Notice></div>
      {notice ? <div className={styles.saved}><Notice tone={notice.tone}>{notice.text}</Notice></div> : null}
      <div className={styles.actions}>
        <Button variant="brand" size="sm" leadingIcon={<Check size={14} />} disabled={decided || errors.length > 0 || busy} onClick={() => setDialog("approve")}>承認して反映</Button>
        <Button variant="danger" size="sm" leadingIcon={<X size={14} />} disabled={decided || busy} onClick={() => setDialog("reject")}>却下</Button>
      </div>
      <ConfirmDialog open={dialog === "approve"} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => decide("approve")} title="この候補を承認して本番 DB に反映します" description="検証を再実行したうえで、手入力と同じ経路で本番テーブルに書き込み、監査ログに記録します。取り消せません。" confirmLabel="承認して反映する" />
      <ConfirmDialog open={dialog === "reject"} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => decide("reject")} tone="danger" title="この候補を却下しますか？" description="却下した候補は本番 DB に登録されません。" confirmLabel="却下する">
        <Field label="却下の理由（任意・500 文字まで）" htmlFor={`reject-reason-${item.id}`}>
          <Input id={`reject-reason-${item.id}`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
        </Field>
      </ConfirmDialog>
    </Card>
  );
}
