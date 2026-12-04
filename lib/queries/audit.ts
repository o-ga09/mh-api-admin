"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { ListAuditParams } from "../api/client.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

export function useAuditList(params: ListAuditParams) {
  return useQuery({ queryKey: keys.auditList(params), queryFn: () => adminApi.listAudit(params), placeholderData: keepPreviousData });
}
