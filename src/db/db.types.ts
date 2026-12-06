import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';

export const DB_TOKEN = 'DB';

export type DrizzleDb = BunSQLiteDatabase;

export const USER_ROLES = ['USER', 'REVIEWER', 'APPROVER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const DOCUMENT_STATUSES = ['DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
