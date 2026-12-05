"use client";

import { Check, RotateCcw, Save, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { StatusBadge } from "@/components/ui/Status";
import { Notice } from "@/components/ui/States";
import { userErrorText } from "@/lib/api/errors";
import { buildCorrected, changedKeys, payloadText } from "@/lib/domain/form";
import { userError } from "@/lib/queries/error";
import { useDecideStaging, useSaveCorrected } from "@/lib/queries/staging";
import type { FieldDef } from "@/lib/domain/types";
import type { StagingView } from "@/lib/domain/staging-view";
import { formatDateTime } from "@/lib/format";
import { STAGING_STATUS, VALIDATION } from "@/lib/status";
import styles from "./CandidateReview.module.css";

interface Props {
  view: StagingView;
  fields: readonly FieldDef[];
}

type Notice = null | { tone: "success" | "danger"; text: string };

/**
 * 抽出候補 1 件の確認・修正・承認・却下。
 * 値は編集でき、「修正を保存」で修正後データ（corrected）として保存する（API が修正後の値で検証し直す）。
 * 承認 = 保存済みの値（corrected があればそれ）で検証を再実行して本番テーブルへ反映（pending → registered）。未保存の編集があるうちは承認できない。
 */
export function CandidateReview({ view, fields }: Props) {
  const { item, label, errors } = view;
  const [dialog, setDialog] = useState<null | "approve" | "reject" | "revert">(null);
  const [reason, setReason] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const decide = useDecideStaging();
  const save = useSaveCorrected();
  const busy = decide.isPending || save.isPending;
  const [notice, setNotice] = useState<Notice>(null);
  const status = item.status;
  const decided = status !== "pending";
  const v = VALIDATION[errors.length ? "error" : "ok"];
  const errorOf = (key: string) => errors.find((e) => e.field === key)?.message;
  const dirty = changedKeys(fields, item.payload, edits).length > 0;
  const valueOf = (key: string) => edits[key] ?? payloadText(item.payload[key]);
  const setEdit = (key: string, value: string) => { setNotice(null); setEdits((e) => ({ ...e, [key]: value })); };

  async function saveCorrection() {
    if (busy || !dirty) return;
    try {
      await save.mutateAsync({ id: item.id, corrected: buildCorrected(fields, item.payload, edits) });
      setEdits({});
      setNotice({ tone: "success", text: "修正を保存しました。検証をやり直した結果を表示しています。" });
    } catch (e) {
      setNotice({ tone: "danger", text: userErrorText(userError(e)) });
    }
  }

  async function revert() {
    if (busy) return;
    try {
      await save.mutateAsync({ id: item.id, corrected: null });
      setDialog(null);
      setEdits({});
      setNotice({ tone: "success", text: "修正を取り消して、抽出した値に戻しました" });
    } catch (e) {
      setDialog(null);
      setNotice({ tone: "danger", text: userErrorText(userError(e)) });
    }
  }

  async function decideItem(action: "approve" | "reject") {
    if (busy) return;
    try {
      const [one] = await decide.mutateAsync({ action, ids: [item.id], reason: action === "reject" ? reason : undefined });
      setDialog(null);
      if (!one?.ok) return setNotice({ tone: "danger", text: one ? userErrorText(one.error) : "結果を取得できませんでした" });
      setNotice({ tone: "success", text: action === "approve" ? "承認して本番に反映しました" : "却下しました" });
    } catch (e) {
      setDialog(null);
      setNotice({ tone: "danger", text: userErrorText(userError(e)) });
    }
  }

  return (
    <Card>
      <div className={styles.candHead}>
        <h3 className={styles.candTitle}>{label}</h3>
        {item.corrected ? <StatusBadge status="running" label="修正済み" /> : null}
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
          const common = { id, value: valueOf(f.key), disabled: decided || busy, invalid: Boolean(errorOf(f.key)), onChange: (e: { target: { value: string } }) => setEdit(f.key, e.target.value) };
          return (
            <div key={f.key} className={f.type === "textarea" ? styles.full : undefined}>
              <Field label={f.label} htmlFor={id} required={f.required} error={errorOf(f.key)}>
                {f.type === "textarea" ? <Textarea rows={3} {...common} /> : f.type === "select" ? (
                  <Select {...common}>
                    {[...new Set(["", ...(f.options ?? []), common.value])].map((o) => <option key={o} value={o}>{o || "未設定"}</option>)}
                  </Select>
                ) : <Input {...common} inputMode={f.type === "number" ? "numeric" : undefined} />}
              </Field>
            </div>
          );
        })}
      </div>
      {!decided ? (
        <div className={styles.saved}>
          <Notice tone={dirty ? "warning" : "info"}>
            {dirty ? "未保存の修正があります。「修正を保存」すると検証をやり直します。承認は保存したあとにできます。" : "値は直接修正できます。保存した修正は、承認するときの反映内容になります（抽出した値は残ります）。"}
          </Notice>
        </div>
      ) : null}
      {notice ? <div className={styles.saved}><Notice tone={notice.tone}>{notice.text}</Notice></div> : null}
      <div className={styles.actions}>
        <Button variant="secondary" size="sm" leadingIcon={<Save size={14} />} disabled={decided || !dirty || busy} onClick={saveCorrection}>修正を保存</Button>
        <Button variant="small" size="sm" leadingIcon={<RotateCcw size={14} />} disabled={decided || busy || (!item.corrected && !dirty)} onClick={() => (item.corrected ? setDialog("revert") : setEdits({}))}>
          {item.corrected ? "修正を取り消す" : "編集を破棄"}
        </Button>
        <Button variant="brand" size="sm" leadingIcon={<Check size={14} />} disabled={decided || errors.length > 0 || dirty || busy} onClick={() => setDialog("approve")}>承認して反映</Button>
        <Button variant="danger" size="sm" leadingIcon={<X size={14} />} disabled={decided || busy} onClick={() => setDialog("reject")}>却下</Button>
      </div>
      <ConfirmDialog open={dialog === "approve"} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => decideItem("approve")} title="この候補を承認して本番 DB に反映します" description="検証を再実行したうえで、手入力と同じ経路で本番テーブルに書き込み、監査ログに記録します。取り消せません。" confirmLabel="承認して反映する" />
      <ConfirmDialog open={dialog === "reject"} busy={busy} onCancel={() => setDialog(null)} onConfirm={() => decideItem("reject")} tone="danger" title="この候補を却下しますか？" description="却下した候補は本番 DB に登録されません。" confirmLabel="却下する">
        <Field label="却下の理由（任意・500 文字まで）" htmlFor={`reject-reason-${item.id}`}>
          <Input id={`reject-reason-${item.id}`} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
        </Field>
      </ConfirmDialog>
      <ConfirmDialog open={dialog === "revert"} busy={busy} onCancel={() => setDialog(null)} onConfirm={revert} tone="danger" title="保存した修正を取り消しますか？" description="修正後の値は破棄され、抽出した値に戻ります。" confirmLabel="取り消す" />
    </Card>
  );
}
