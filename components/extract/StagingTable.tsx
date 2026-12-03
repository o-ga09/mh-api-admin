"use client";

import { Check, Database, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Checkbox } from "@/components/ui/Form";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import type { StagingItem, StagingStatus } from "@/lib/data/types";
import { formatDateTime } from "@/lib/format";
import { STAGING_STATUS, VALIDATION } from "@/lib/status";
import styles from "./StagingTable.module.css";

type Row = StagingItem & { tableLabel: string };
type Action = "approved" | "rejected" | "registered";
const ACTION_TEXT: Record<Action, { title: string; confirm: string; desc: string }> = {
  approved: { title: "承認します", confirm: "承認する", desc: "承認した候補は反映待ちになります。" },
  rejected: { title: "却下します", confirm: "却下する", desc: "却下した候補は本番 DB に登録されません。" },
  registered: { title: "本番 DB に反映します", confirm: "反映する", desc: "本番データを書き換えます。検証を再実行したうえで、手入力と同じ経路で登録します。" },
};

export function StagingTable({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<null | { action: Action; ids: string[] }>(null);
  const [done, setDone] = useState<string | null>(null);

  const visible = useMemo(() => rows.filter((r) => filter === "all" || r.status === "pending"), [rows, filter]);
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const blocked = (r: Row) => r.validation.level === "error";
  const selectable = visible.filter((r) => r.status === "pending" && !blocked(r));

  function apply() {
    if (!pending) return;
    const next: StagingStatus = pending.action;
    setRows((rs) => rs.map((r) => (pending.ids.includes(r.id) ? { ...r, status: next } : r)));
    setSelected(new Set());
    setDone(`${pending.ids.length} 件を「${STAGING_STATUS[next].label}」にしました（モック: 実際には書き込んでいません）`);
    setPending(null);
  }
  const ask = (action: Action, ids: string[]) => { setDone(null); setPending({ action, ids }); };
  const targets = pending ? rows.filter((r) => pending.ids.includes(r.id)) : [];

  return (
    <>
      <div className={styles.bar}>
        <div className={styles.filters} role="group" aria-label="表示の絞り込み">
          <Button variant={filter === "pending" ? "primary" : "secondary"} size="sm" aria-pressed={filter === "pending"} onClick={() => setFilter("pending")}>承認待ち</Button>
          <Button variant={filter === "all" ? "primary" : "secondary"} size="sm" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>すべて</Button>
        </div>
        <Button variant="brand" size="sm" leadingIcon={<Check size={14} />} disabled={selected.size === 0} onClick={() => ask("approved", [...selected])}>選択を承認</Button>
        <Button variant="danger" size="sm" leadingIcon={<X size={14} />} disabled={selected.size === 0} onClick={() => ask("rejected", [...selected])}>選択を却下</Button>
        <span className={styles.sel} aria-live="polite">{selected.size} 件選択中</span>
      </div>
      {done ? <div style={{ padding: "var(--space-4) var(--space-5) 0" }}><Notice tone="success">{done}</Notice></div> : null}
      {visible.length === 0 ? (
        <EmptyState emoji="✅" title="承認待ちはありません">抽出結果が届くと、ここに並びます。</EmptyState>
      ) : (
        <DataTable
          caption="承認待ち（ステージング）の一覧"
          rows={visible}
          rowKey={(r) => r.id}
          columns={[
            { key: "sel", width: "2.5rem", header: <span className="sr-only">選択</span>, cell: (r) => (r.status === "pending" && !blocked(r) ? <Checkbox aria-label={`${r.label} を選択`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /> : null) },
            { key: "item", header: "候補", cell: (r) => (<><Link href={`/extract/jobs/${r.jobId}`} style={{ fontWeight: 700 }}>{r.label}</Link><div className="muted" style={{ fontSize: "var(--text-4xs)" }}>{r.tableLabel} ・ <span className="mono">{r.jobId}</span></div></>) },
            { key: "val", header: "検証", cell: (r) => (<><StatusBadge status={VALIDATION[r.validation.level].kind} label={VALIDATION[r.validation.level].label} />{r.validation.messages.length ? <ul className={styles.msgs}>{r.validation.messages.map((m) => <li key={m}>{m}</li>)}</ul> : null}</>) },
            { key: "st", header: "状態", cell: (r) => <StatusBadge status={STAGING_STATUS[r.status].kind} label={STAGING_STATUS[r.status].label} /> },
            { key: "at", header: "作成", cell: (r) => <span className="muted">{formatDateTime(r.createdAt)}</span> },
            {
              key: "act", header: <span className="sr-only">操作</span>, align: "right", cell: (r) => (
                <div className={styles.acts}>
                  {r.status === "pending" ? (
                    <>
                      <Button variant="small" size="sm" disabled={blocked(r)} aria-label={`${r.label} を承認`} onClick={() => ask("approved", [r.id])}>承認</Button>
                      <Button variant="small" size="sm" aria-label={`${r.label} を却下`} onClick={() => ask("rejected", [r.id])}>却下</Button>
                    </>
                  ) : null}
                  {r.status === "approved" ? <Button variant="brand" size="sm" leadingIcon={<Database size={14} />} aria-label={`${r.label} を反映`} onClick={() => ask("registered", [r.id])}>反映</Button> : null}
                </div>
              ),
            },
          ]}
        />
      )}
      <ConfirmDialog
        open={pending !== null}
        onCancel={() => setPending(null)}
        onConfirm={apply}
        tone={pending?.action === "rejected" ? "danger" : "default"}
        title={pending ? `${targets.length} 件を${ACTION_TEXT[pending.action].title}` : ""}
        description={pending ? ACTION_TEXT[pending.action].desc : undefined}
        confirmLabel={pending ? ACTION_TEXT[pending.action].confirm : ""}
      >
        <ul className={styles.list}>{targets.map((t) => <li key={t.id}>{t.tableLabel}: {t.label}</li>)}</ul>
      </ConfirmDialog>
      <span className="sr-only">{selectable.length} 件が選択可能</span>
    </>
  );
}
