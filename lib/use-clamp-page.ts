"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** 最後のページより先を指定されたら、最後のページへ移す（総件数があるのに空表示にならないように） */
export function useClampPage(data: { items: unknown[]; total: number; pageSize: number } | undefined, page: number, hrefFor: (page: number) => string) {
  const router = useRouter();
  const outOfRange = Boolean(data && data.items.length === 0 && data.total > 0 && page > 1);
  const target = data ? hrefFor(Math.ceil(data.total / data.pageSize)) : null;
  useEffect(() => {
    if (outOfRange && target) router.replace(target);
  }, [outOfRange, target, router]);
}
