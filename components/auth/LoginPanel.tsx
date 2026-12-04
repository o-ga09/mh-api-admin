import { LogIn } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/States";
import styles from "./LoginPanel.module.css";

/** ログイン画面の中身。action は Google ログインを始める Server Action（ADR-0002） */
export function LoginPanel({ state, action }: { state: "denied" | "failed" | null; action: () => Promise<void> }) {
  return (
    <main className={styles.page}>
      <Card className={styles.card}>
        <div>
          <p className={styles.eyebrow}>OWNER CONSOLE</p>
          <h1 className={styles.title}>MH-API Admin</h1>
        </div>
        <p className={styles.lead}>オーナー専用の管理画面です。許可されたアカウントでのみログインできます。</p>
        {state === "denied" ? (
          <div className={styles.left}>
            <Notice tone="danger" title="このアカウントは許可されていません">許可リストにないアカウントではデータにアクセスできません。別のアカウントでお試しください。</Notice>
          </div>
        ) : null}
        {state === "failed" ? (
          <div className={styles.left}>
            <Notice tone="danger" title="ログインできませんでした">Google との認証に失敗しました。時間をおいて、もう一度お試しください。</Notice>
          </div>
        ) : null}
        <form action={action} className={styles.form}>
          <Button type="submit" variant="primary" className={styles.btn} leadingIcon={<LogIn size={18} />}>
            Google でログイン
          </Button>
        </form>
        <p className={styles.note}>ログイン後、サーバー側で許可リストと照合します。</p>
      </Card>
    </main>
  );
}
