import { PlugZap } from "lucide-react";
import { Badge } from "./Badge";
import { Notice } from "./States";

/** 管理 API にまだ繋がっていない項目の印（固定のモック値を表示している） */
export function UnconnectedBadge({ label = "未接続" }: { label?: string }) {
  return (
    <Badge tone="neutral" icon={<PlugZap size={12} />} title="管理 API に未接続です。表示は固定のモック値です">
      {label}
    </Badge>
  );
}

/** 画面（または区画）全体が未接続のときの注記 */
export function UnconnectedNotice({ title = "この項目は未接続です", children }: { title?: string; children?: string }) {
  return (
    <Notice tone="warning" title={title}>
      {children ?? "表示は固定のモック値です。実データには接続していません。"}
    </Notice>
  );
}
