import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { AuditService } from '../audit/audit.service.js';
import type { JwtPayload } from '../auth/auth.types.js';
import { DB_TOKEN } from '../db/db.types.js';
import { users } from '../db/schema.js';
import { FilesService } from '../files/files.service.js';
import { DocumentsService } from './documents.service.js';

function createTestDb() {
  const sqlite = new BetterSqlite3(':memory:');
  sqlite.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'USER',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT,
      tags TEXT,
      status TEXT NOT NULL DEFAULT 'DRAFT',
      owner_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE document_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id),
      version INTEGER NOT NULL,
      file_path TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      created_by_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL
    );
    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id INTEGER NOT NULL REFERENCES documents(id),
      user_id INTEGER NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      detail TEXT,
      created_at INTEGER NOT NULL
    );
  `);
  return { sqlite, db: drizzle(sqlite) };
}

describe('DocumentsService', () => {
  let service: DocumentsService;
  let sqlite: BetterSqlite3.Database;
  let filesService: {
    getStreamableFile: ReturnType<typeof vi.fn>;
    safeUnlink: ReturnType<typeof vi.fn>;
  };

  const ownerUser: JwtPayload = { sub: 1, email: 'owner@example.com', role: 'USER' };
  const otherUser: JwtPayload = { sub: 2, email: 'other@example.com', role: 'USER' };
  const reviewerUser: JwtPayload = { sub: 3, email: 'reviewer@example.com', role: 'REVIEWER' };
  const approverUser: JwtPayload = { sub: 4, email: 'approver@example.com', role: 'APPROVER' };

  const fakeFile = (name = 'sop.pdf'): Express.Multer.File =>
    ({
      originalname: name,
      path: `/tmp/${name}`,
      size: 1234,
      mimetype: 'application/pdf',
    }) as Express.Multer.File;

  beforeEach(async () => {
    const setup = createTestDb();
    sqlite = setup.sqlite;
    const db = setup.db;

    await db.insert(users).values([
      { email: ownerUser.email, password: 'h', name: 'Owner', role: 'USER' },
      { email: otherUser.email, password: 'h', name: 'Other', role: 'USER' },
      { email: reviewerUser.email, password: 'h', name: 'Reviewer', role: 'REVIEWER' },
      { email: approverUser.email, password: 'h', name: 'Approver', role: 'APPROVER' },
    ]);

    filesService = {
      getStreamableFile: vi.fn(),
      safeUnlink: vi.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        DocumentsService,
        AuditService,
        { provide: DB_TOKEN, useValue: db },
        { provide: FilesService, useValue: filesService },
      ],
    }).compile();

    service = moduleRef.get(DocumentsService);
  });

  afterEach(() => {
    sqlite.close();
  });

  it('creates a document as DRAFT owned by the caller and supports search/filter/pagination', async () => {
    const doc1 = await service.create(
      { title: 'ISO 9001 Manual', category: 'SOP', tags: 'iso,quality' },
      ownerUser,
    );
    await service.create(
      { title: 'HR Onboarding Guide', category: 'HR', tags: 'people,onboarding' },
      ownerUser,
    );

    expect(doc1.status).toBe('DRAFT');
    expect(doc1.ownerId).toBe(ownerUser.sub);

    const searchResult = await service.findAll({ q: 'quality', page: 1, limit: 10 });
    expect(searchResult.data).toHaveLength(1);
    expect(searchResult.data[0].title).toBe('ISO 9001 Manual');
    expect(searchResult.meta.total).toBe(1);

    const categoryResult = await service.findAll({ category: 'HR', page: 1, limit: 10 });
    expect(categoryResult.data).toHaveLength(1);
    expect(categoryResult.data[0].title).toBe('HR Onboarding Guide');
  });

  it('prevents non-owner/non-approver from updating a document', async () => {
    const doc = await service.create({ title: 'Safety Policy' }, ownerUser);

    await expect(
      service.update(doc.id, { title: 'Tampered' }, otherUser),
    ).rejects.toThrow(ForbiddenException);

    const updatedByApprover = await service.update(
      doc.id,
      { title: 'Safety Policy v2' },
      approverUser,
    );
    expect(updatedByApprover.title).toBe('Safety Policy v2');
  });

  it('enforces strict ISO workflow: requires version before submit, locks edits in review, and logs audit rows', async () => {
    const doc = await service.create({ title: 'Lab Procedure' }, ownerUser);

    // Cannot submit without at least one uploaded file version.
    await expect(service.submit(doc.id, ownerUser)).rejects.toThrow(BadRequestException);

    // Upload v1 -> submit -> cannot edit while IN_REVIEW.
    const v1 = await service.uploadVersion(doc.id, fakeFile('lab-v1.pdf'), ownerUser);
    expect(v1.version).toBe(1);

    const submitted = await service.submit(doc.id, ownerUser);
    expect(submitted.status).toBe('IN_REVIEW');

    await expect(
      service.update(doc.id, { title: 'Edit during review' }, ownerUser),
    ).rejects.toThrow(BadRequestException);

    // Reviewer rejects -> uploading v2 reopens as DRAFT -> resubmit -> Approver approves.
    const rejected = await service.review(
      doc.id,
      { decision: 'reject', comment: 'Missing signature block' },
      reviewerUser,
    );
    expect(rejected.status).toBe('REJECTED');

    const v2 = await service.uploadVersion(doc.id, fakeFile('lab-v2.pdf'), ownerUser);
    expect(v2.version).toBe(2);

    const reopened = await service.findOne(doc.id);
    expect(reopened.status).toBe('DRAFT');

    await service.submit(doc.id, ownerUser);
    const approved = await service.review(
      doc.id,
      { decision: 'approve', comment: 'Compliant' },
      approverUser,
    );
    expect(approved.status).toBe('APPROVED');

    // Cannot edit once APPROVED.
    await expect(
      service.update(doc.id, { title: 'Edit after approval' }, approverUser),
    ).rejects.toThrow(BadRequestException);

    const logs = await service.getAuditLogs(doc.id);
    expect(logs.length).toBe(7);
    expect(logs.map((l) => l.action)).toContain('VERSION_CREATED');
    expect(logs.map((l) => l.action)).toContain('STATUS_CHANGED');
  });
});
