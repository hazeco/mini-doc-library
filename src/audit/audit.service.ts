import { Inject, Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { DB_TOKEN } from '../db/db.types.js';
import type { DrizzleDb } from '../db/db.types.js';
import { auditLogs } from '../db/schema.js';

export type AuditLogRecord = typeof auditLogs.$inferSelect;

export interface CreateAuditLogInput {
  documentId: number;
  userId: number;
  action: string;
  detail?: string;
}

/**
 * Minimal Drizzle executor interface accepted by recordSync so callers
 * can write audit rows inside an existing db.transaction(tx => ...).
 */
export type AuditTxExecutor = Pick<DrizzleDb, 'insert'>;

@Injectable()
export class AuditService {
  constructor(@Inject(DB_TOKEN) private readonly db: DrizzleDb) {}

  recordSync(tx: AuditTxExecutor, input: CreateAuditLogInput): void {
    tx.insert(auditLogs)
      .values({
        documentId: input.documentId,
        userId: input.userId,
        action: input.action,
        detail: input.detail ?? null,
      })
      .run();
  }

  async listByDocument(documentId: number): Promise<AuditLogRecord[]> {
    return this.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.documentId, documentId))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id));
  }
}
