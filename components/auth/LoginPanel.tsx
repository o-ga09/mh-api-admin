import { LogIn } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/States";
import styles from "./LoginPanel.module.css";

/** ログイン画面の中身。見た目のみで、認証は実装時に Google ログインへ接続する（ADR-0002） */
export function LoginPanel({ denied }: { denied: boolean }) {
  return (
    <main className={styles.page}>
      <Card className={styles.card}>
        <div>
          <p className={styles.eyebrow}>OWNER CONSOLE</p>
          <h1 className={styles.title}>MH-API Admin</h1>
        </div>
        <p className={styles.lead}>オーナー専用の管理画面です。許可されたアカウントでのみログインできます。</p>
        {denied ? (
          <div className={styles.left}>
            <Notice tone="danger" title="このアカウントは許可されていません">許可リストにないアカウントではデータにアクセスできません。別のアカウントでお試しください。</Notice>
          </div>
        ) : null}
        <ButtonLink href="/" variant="primary" className={styles.btn} leadingIcon={<LogIn size={18} />}>
          Google でログイン
        </ButtonLink>
        <p className={styles.note}>ログイン後、サーバー側で許可リストと照合します。</p>
      </Card>
    </main>
  );
}
