import { AUDIT } from "./mock-db";
import type { AuditEntry } from "./types";

export async function listAudit(): Promise<AuditEntry[]> {
  return AUDIT;
}
