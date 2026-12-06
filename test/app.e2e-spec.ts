import fs from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { DB_TOKEN } from '../src/db/db.types.js';
import { users } from '../src/db/schema.js';

function createE2eDb() {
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

describe('Mini Document Library (e2e happy path)', () => {
  let app: INestApplication<App>;
  let sqlite: BetterSqlite3.Database;
  const uploadedFiles: string[] = [];

  beforeAll(async () => {
    const setup = createE2eDb();
    sqlite = setup.sqlite;
    const db = setup.db;

    // Seed an initial APPROVER so we can test the full workflow via HTTP endpoints.
    const approverHash = await bcrypt.hash('Approver123!', 4);
    await db.insert(users).values({
      email: 'approver@example.com',
      password: approverHash,
      name: 'Chief Approver',
      role: 'APPROVER',
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DB_TOKEN)
      .useValue(db)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    sqlite.close();
    for (const filePath of uploadedFiles) {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
  });

  it('register -> login -> create document -> upload version -> submit -> approve', async () => {
    const server = app.getHttpServer();

    // 1. Register a regular user
    const registerRes = await request(server)
      .post('/auth/register')
      .send({
        email: 'alice@example.com',
        password: 'Password123!',
        name: 'Alice Writer',
      })
      .expect(201);

    expect(registerRes.body.role).toBe('USER');
    expect(registerRes.body.password).toBeUndefined();

    // 2. Login as Alice
    const loginRes = await request(server)
      .post('/auth/login')
      .send({
        email: 'alice@example.com',
        password: 'Password123!',
      })
      .expect(200);

    const userToken = loginRes.body.access_token as string;
    expect(userToken).toBeTruthy();

    // Verify /users/me
    const meRes = await request(server)
      .get('/users/me')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(meRes.body.email).toBe('alice@example.com');

    // 3. Create a document (starts as DRAFT)
    const createDocRes = await request(server)
      .post('/documents')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        title: 'ISO-9001 Quality Procedure',
        description: 'Document control standard operating procedure',
        category: 'SOP',
        tags: 'iso,quality',
      })
      .expect(201);

    const docId = createDocRes.body.id as number;
    expect(createDocRes.body.status).toBe('DRAFT');

    // 4. Upload version 1
    const uploadRes = await request(server)
      .post(`/documents/${docId}/versions`)
      .set('Authorization', `Bearer ${userToken}`)
      .attach('file', Buffer.from('ISO-9001 v1 content'), {
        filename: 'iso-9001-v1.txt',
        contentType: 'text/plain',
      })
      .expect(201);

    expect(uploadRes.body.version).toBe(1);
    expect(uploadRes.body.fileName).toBe('iso-9001-v1.txt');
    if (typeof uploadRes.body.filePath === 'string') {
      uploadedFiles.push(uploadRes.body.filePath);
    }

    // Verify list versions + download
    const versionsRes = await request(server)
      .get(`/documents/${docId}/versions`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(versionsRes.body).toHaveLength(1);

    const downloadRes = await request(server)
      .get(`/documents/${docId}/versions/1/download`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(Buffer.from(downloadRes.body).toString('utf8')).toBe('ISO-9001 v1 content');

    // 5. Submit for review (DRAFT -> IN_REVIEW)
    const submitRes = await request(server)
      .post(`/documents/${docId}/submit`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);
    expect(submitRes.body.status).toBe('IN_REVIEW');

    // 6. Login as APPROVER and approve (IN_REVIEW -> APPROVED)
    const approverLoginRes = await request(server)
      .post('/auth/login')
      .send({
        email: 'approver@example.com',
        password: 'Approver123!',
      })
      .expect(200);
    const approverToken = approverLoginRes.body.access_token as string;

    const approveRes = await request(server)
      .post(`/documents/${docId}/review`)
      .set('Authorization', `Bearer ${approverToken}`)
      .send({
        decision: 'approve',
        comment: 'Meets ISO-9001 requirements',
      })
      .expect(200);
    expect(approveRes.body.status).toBe('APPROVED');

    // 7. Verify audit trail contains version creation + both status transitions
    const auditRes = await request(server)
      .get(`/documents/${docId}/audit`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect(auditRes.body).toHaveLength(3);
    const actions = (auditRes.body as Array<{ action: string }>).map((a) => a.action);
    expect(actions).toContain('VERSION_CREATED');
    expect(actions.filter((a) => a === 'STATUS_CHANGED')).toHaveLength(2);
  });
});
