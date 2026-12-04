import Link from "next/link";
import { Card } from "./Card";
import styles from "./StatTile.module.css";

/** 件数などの大きな数字 + リンク */
export function StatTile({ label, value, unit, href }: { label: string; value: number | string; unit?: string; href: string }) {
  return (
    <Card interactive>
      <Link href={href} className={styles.link}>
        <p className={styles.label}>{label}</p>
        <p className={styles.value}>
          {value}
          {unit ? <span className={styles.unit}>{unit}</span> : null}
        </p>
      </Link>
    </Card>
  );
}
