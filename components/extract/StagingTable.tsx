"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Checkbox, Field, Input } from "@/components/ui/Form";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { userErrorText } from "@/lib/api/errors";
import type { StagingView } from "@/lib/domain/staging-view";
import { userError } from "@/lib/queries/error";
import { useDecideStaging } from "@/lib/queries/staging";
import { formatDateTime } from "@/lib/format";
import { STAGING_STATUS, VALIDATION } from "@/lib/status";
import styles from "./StagingTable.module.css";
import { Text, VisuallyHidden } from "@/components/ui/Layout";

type Action = "approve" | "reject";
const ACTION_TEXT: Record<Action, { title: string; confirm: string; desc: string }> = {
  approve: { title: "承認して本番 DB に反映します", confirm: "承認して反映する", desc: "検証を再実行したうえで、手入力と同じ経路で本番テーブルに書き込み、監査ログに記録します。取り消せません。" },
  reject: { title: "却下します", confirm: "却下する", desc: "却下した候補は本番 DB に登録されません。" },
};
const DONE: Record<Action, string> = { approve: "承認（本番へ反映）", reject: "却下" };

interface Props {
  rows: StagingView[];
  /** 表示中の状態（空表示の文言に使う） */
  filterLabel: string;
  /** 状態の絞り込み（サーバー側で作ったリンク） */
  filters: ReactNode;
  /** ジョブ ID から、そのジョブで絞り込んだ一覧へのリンクを作る */
  jobHref: (jobId: string) => string;
}

export function StagingTable({ rows, filterLabel, filters, jobHref }: Props) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [pending, setPending] = useState<null | { action: Action; ids: number[] }>(null);
  const [reason, setReason] = useState("");
  const decide = useDecideStaging();
  const busy = decide.isPending;
  const [notice, setNotice] = useState<null | { tone: "success" | "warning" | "danger"; title: string; text?: string }>(null);

  const statusOf = (v: StagingView) => v.item.status;
  const blocked = (v: StagingView) => v.errors.length > 0;
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectable = rows.filter((r) => statusOf(r) === "pending" && !blocked(r)).map((r) => r.item.id);
  const selectedCount = selectable.filter((id) => selected.has(id)).length;
  const allSelected = selectable.length > 0 && selectedCount === selectable.length;
  const toggleAll = () => setSelected((s) => { const n = new Set(s); for (const id of selectable) { if (allSelected) n.delete(id); else n.add(id); } return n; });
  const ask = (action: Action, ids: number[]) => { setNotice(null); setReason(""); setPending({ action, ids }); };
  const targets = pending ? rows.filter((r) => pending.ids.includes(r.item.id)) : [];

  async function apply() {
    if (!pending || busy) return;
    const { action, ids } = pending;
    try {
      const results = await decide.mutateAsync({ action, ids, reason: action === "reject" ? reason : undefined });
      setPending(null);
      setSelected(new Set());
      const ok = results.filter((x) => x.ok).map((x) => x.id);
      const failed = results.flatMap((x) => (x.ok ? [] : [{ id: x.id, text: userErrorText(x.error) }]));
      const label = (id: number) => rows.find((v) => v.item.id === id)?.label ?? `#${id}`;
      if (failed.length === 0) setNotice({ tone: "success", title: `${ok.length} 件を${DONE[action]}しました` });
      else setNotice({ tone: ok.length ? "warning" : "danger", title: `${ok.length} 件を${DONE[action]}し、${failed.length} 件は処理できませんでした`, text: failed.map((f) => `${label(f.id)}: ${f.text}`).join(" / ") });
    } catch (e) {
      setPending(null);
      setNotice({ tone: "danger", title: "処理できませんでした", text: userErrorText(userError(e)) });
    }
  }

  return (
    <>
      <div className={styles.bar}>
        <nav className={styles.filters} aria-label="状態で絞り込む">{filters}</nav>
        <Button variant="brand" size="sm" leadingIcon={<Check size={14} />} disabled={selected.size === 0} onClick={() => ask("approve", [...selected])}>選択を承認</Button>
        <Button variant="danger" size="sm" leadingIcon={<X size={14} />} disabled={selected.size === 0} onClick={() => ask("reject", [...selected])}>選択を却下</Button>
        <span className={styles.sel} aria-live="polite">{selected.size} 件選択中</span>
      </div>
      {notice ? <div className={styles.done}><Notice tone={notice.tone} title={notice.title}>{notice.text}</Notice></div> : null}
      {rows.length === 0 ? (
        <EmptyState emoji="✅" title={`${filterLabel}の候補はありません`}>抽出結果が届くと、ここに並びます。</EmptyState>
      ) : (
        <DataTable
          caption="ステージング（抽出結果の候補）の一覧"
          rows={rows}
          rowKey={(r) => r.item.id}
          columns={[
            { key: "sel", width: "2.5rem", header: <Checkbox aria-label="このページの承認できる候補をすべて選択" disabled={selectable.length === 0} checked={allSelected} ref={(el) => { if (el) el.indeterminate = selectedCount > 0 && !allSelected; }} onChange={toggleAll} />, cell: (r) => (statusOf(r) === "pending" && !blocked(r) ? <Checkbox aria-label={`${r.label} を選択`} checked={selected.has(r.item.id)} onChange={() => toggle(r.item.id)} /> : null) },
            { key: "item", header: "候補", cell: (r) => (<><Link href={`/extract/jobs/${r.item.jobId}`}><Text bold>{r.label}</Text></Link><div className={styles.sub}>{r.tableLabel}{r.item.operation === "update" ? `（更新 #${r.item.targetId}）` : ""} ・ <Link href={jobHref(r.item.jobId)} aria-label={`ジョブ ${r.item.jobId} で絞り込む`}><Text mono>{r.item.jobId}</Text></Link></div></>) },
            { key: "val", header: "検証", cell: (r) => (<><StatusBadge status={VALIDATION[blocked(r) ? "error" : "ok"].kind} label={VALIDATION[blocked(r) ? "error" : "ok"].label} />{r.errors.length ? <ul className={styles.msgs}>{r.errors.map((m) => <li key={`${m.field}-${m.message}`}>{m.field}: {m.message}</li>)}</ul> : null}</>) },
            { key: "st", header: "状態", cell: (r) => (<><StatusBadge status={STAGING_STATUS[statusOf(r)].kind} label={STAGING_STATUS[statusOf(r)].label} />{statusOf(r) === "rejected" && r.item.rejectReason ? <div className={styles.sub}>理由: {r.item.rejectReason}</div> : null}{r.item.reviewedBy ? <div className={styles.sub}>{r.item.reviewedBy} ・ {formatDateTime(r.item.reviewedAt)}</div> : null}</>) },
            { key: "at", header: "作成", cell: (r) => <Text tone="muted">{formatDateTime(r.item.createdAt)}</Text> },
            {
              key: "act", header: <VisuallyHidden>操作</VisuallyHidden>, align: "right", cell: (r) => (
                <div className={styles.acts}>
                  {statusOf(r) === "pending" ? (
                    <>
                      <Button variant="small" size="sm" disabled={blocked(r)} aria-label={`${r.label} を承認`} onClick={() => ask("approve", [r.item.id])}>承認</Button>
                      <Button variant="small" size="sm" aria-label={`${r.label} を却下`} onClick={() => ask("reject", [r.item.id])}>却下</Button>
                    </>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      )}
      <ConfirmDialog
        open={pending !== null}
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={apply}
        tone={pending?.action === "reject" ? "danger" : "default"}
        title={pending ? `${targets.length} 件を${ACTION_TEXT[pending.action].title}` : ""}
        description={pending ? ACTION_TEXT[pending.action].desc : undefined}
        confirmLabel={pending ? ACTION_TEXT[pending.action].confirm : ""}
      >
        <ul className={styles.list}>{targets.map((t) => <li key={t.item.id}>{t.tableLabel}: {t.label}</li>)}</ul>
        {pending?.action === "reject" ? (
          <Field label="却下の理由（任意・500 文字まで）" htmlFor="reject-reason">
            <Input id="reject-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
          </Field>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
