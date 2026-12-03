import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/States";

export default function NotFound() {
  return (
    <Card>
      <EmptyState emoji="🔎" title="見つかりませんでした" actions={<ButtonLink variant="secondary" href="/">ダッシュボードへ</ButtonLink>}>
        指定されたデータ・画面は存在しないか、削除されています。
      </EmptyState>
    </Card>
  );
}
