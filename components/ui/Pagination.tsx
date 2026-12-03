import { ChevronLeft, ChevronRight } from "lucide-react";
import { ButtonLink } from "./Button";
import styles from "./Pagination.module.css";

interface Props {
  page: number;
  pageSize: number;
  total: number;
  /** ページ番号から URL を作る */
  hrefFor: (page: number) => string;
}

export function Pagination({ page, pageSize, total, hrefFor }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className={styles.bar} aria-label="ページ送り">
      <span>
        {total} 件中 {from}–{to} 件（{page} / {pages} ページ）
      </span>
      <div className={styles.pages}>
        <ButtonLink variant="secondary" size="sm" href={hrefFor(page - 1)} aria-disabled={page <= 1} tabIndex={page <= 1 ? -1 : undefined} leadingIcon={<ChevronLeft size={14} />}>
          前へ
        </ButtonLink>
        <ButtonLink variant="secondary" size="sm" href={hrefFor(page + 1)} aria-disabled={page >= pages} tabIndex={page >= pages ? -1 : undefined}>
          次へ
          <ChevronRight size={14} />
        </ButtonLink>
      </div>
    </nav>
  );
}
