import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { VisuallyHidden } from "./Layout";
import styles from "./Table.module.css";

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: "left" | "right";
  width?: string;
  numeric?: boolean;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  caption: string;
  compact?: boolean;
  /** 行を薄く表示する条件（論理削除済みなど） */
  isDim?: (row: T) => boolean;
}

/** 管理画面向けの高密度テーブル。サーバーコンポーネントから使える */
export function DataTable<T>({ columns, rows, rowKey, caption, compact, isDim }: DataTableProps<T>) {
  return (
    <div className={styles.wrap}>
      <table className={cx(styles.table, compact && styles.compact)}>
        <caption><VisuallyHidden>{caption}</VisuallyHidden></caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cx(c.align === "right" && styles.right)} style={c.width ? { width: c.width } : undefined}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cx(isDim?.(row) && styles.dim)}>
              {columns.map((c) => (
                <td key={c.key} className={cx(c.align === "right" && styles.right, c.numeric && styles.num)}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export { styles as tableStyles };
