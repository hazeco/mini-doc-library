import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { StreamableFile } from '@nestjs/common';
import { and, count, desc, eq, like, max, or } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service.js';
import type { AuditLogRecord } from '../audit/audit.service.js';
import type { JwtPayload } from '../auth/auth.types.js';
import { DB_TOKEN } from '../db/db.types.js';
import type { DocumentStatus, DrizzleDb } from '../db/db.types.js';
import { auditLogs, documents, documentVersions } from '../db/schema.js';
import { FilesService } from '../files/files.service.js';
import type { CreateDocumentDto } from './dto/create-document.dto.js';
import type { QueryDocumentsDto } from './dto/query-documents.dto.js';
import type { ReviewDocumentDto } from './dto/review-document.dto.js';
import type { UpdateDocumentDto } from './dto/update-document.dto.js';

export type DocumentRecord = typeof documents.$inferSelect;
export type DocumentVersionRecord = typeof documentVersions.$inferSelect;

export interface PaginatedDocuments {
  data: DocumentRecord[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

@Injectable()
export class DocumentsService {
  constructor(
    @Inject(DB_TOKEN) private readonly db: DrizzleDb,
    private readonly auditService: AuditService,
    private readonly filesService: FilesService,
  ) {}

  async create(dto: CreateDocumentDto, user: JwtPayload): Promise<DocumentRecord> {
    const [created] = await this.db
      .insert(documents)
      .values({
        title: dto.title.trim(),
        description: dto.description ?? null,
        category: dto.category ?? null,
        tags: dto.tags ?? null,
        status: 'DRAFT',
        ownerId: user.sub,
      })
      .returning();

    return created;
  }

  async findAll(query: QueryDocumentsDto): Promise<PaginatedDocuments> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;
    const offset = (page - 1) * limit;

    const conditions = [];

    if (query.q && query.q.trim().length > 0) {
      const pattern = `%${query.q.trim()}%`;
      conditions.push(or(like(documents.title, pattern), like(documents.tags, pattern)));
    }
    if (query.category) {
      conditions.push(eq(documents.category, query.category));
    }
    if (query.status) {
      conditions.push(eq(documents.status, query.status));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [data, countRows] = await Promise.all([
      this.db
        .select()
        .from(documents)
        .where(whereClause)
        .orderBy(desc(documents.createdAt), desc(documents.id))
        .limit(limit)
        .offset(offset),
      this.db.select({ total: count() }).from(documents).where(whereClause),
    ]);

    const total = Number(countRows[0]?.total ?? 0);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: number): Promise<DocumentRecord> {
    const [doc] = await this.db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (!doc) {
      throw new NotFoundException(`Document #${id} not found`);
    }
    return doc;
  }

  async update(id: number, dto: UpdateDocumentDto, user: JwtPayload): Promise<DocumentRecord> {
    const doc = await this.findOne(id);
    this.assertOwnerOrApprover(doc, user);

    if (doc.status === 'IN_REVIEW' || doc.status === 'APPROVED') {
      throw new BadRequestException(
        `Cannot edit a document while its status is ${doc.status}`,
      );
    }

    const [updated] = await this.db
      .update(documents)
      .set({
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
        updatedAt: new Date(),
      })
      .where(eq(documents.id, id))
      .returning();

    return updated;
  }

  async remove(id: number, user: JwtPayload): Promise<void> {
    const doc = await this.findOne(id);
    this.assertOwnerOrApprover(doc, user);

    const versions = await this.db
      .select({ filePath: documentVersions.filePath })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, id));

    this.db.transaction((tx) => {
      tx.delete(auditLogs).where(eq(auditLogs.documentId, id)).run();
      tx.delete(documentVersions).where(eq(documentVersions.documentId, id)).run();
      tx.delete(documents).where(eq(documents.id, id)).run();
    });

    for (const v of versions) {
      this.filesService.safeUnlink(v.filePath);
    }
  }

  async uploadVersion(
    documentId: number,
    file: Express.Multer.File | undefined,
    user: JwtPayload,
  ): Promise<DocumentVersionRecord> {
    if (!file) {
      throw new BadRequestException('A file is required in the "file" field');
    }

    try {
      const doc = await this.findOne(documentId);
      this.assertOwnerOrApprover(doc, user);

      if (doc.status === 'IN_REVIEW' || doc.status === 'APPROVED') {
        throw new BadRequestException(
          `Cannot upload a new version while document status is ${doc.status}`,
        );
      }

      return this.db.transaction((tx) => {
        const versionRow = tx
          .select({ maxVersion: max(documentVersions.version) })
          .from(documentVersions)
          .where(eq(documentVersions.documentId, documentId))
          .get();

        const nextVersion = Number(versionRow?.maxVersion ?? 0) + 1;

        const createdVersion = tx
          .insert(documentVersions)
          .values({
            documentId,
            version: nextVersion,
            filePath: file.path,
            fileName: file.originalname,
            fileSize: file.size,
            createdById: user.sub,
          })
          .returning()
          .get();

        this.auditService.recordSync(tx, {
          documentId,
          userId: user.sub,
          action: 'VERSION_CREATED',
          detail: `Uploaded version v${nextVersion} (${file.originalname})`,
        });

        // ISO rule: uploading a new version on a REJECTED document reopens it as DRAFT for re-submission.
        if (doc.status === 'REJECTED') {
          tx.update(documents)
            .set({ status: 'DRAFT', updatedAt: new Date() })
            .where(eq(documents.id, documentId))
            .run();

          this.auditService.recordSync(tx, {
            documentId,
            userId: user.sub,
            action: 'STATUS_CHANGED',
            detail: `REJECTED -> DRAFT (new version v${nextVersion} uploaded)`,
          });
        } else {
          tx.update(documents)
            .set({ updatedAt: new Date() })
            .where(eq(documents.id, documentId))
            .run();
        }

        return createdVersion;
      });
    } catch (error) {
      this.filesService.safeUnlink(file.path);
      throw error;
    }
  }

  async listVersions(documentId: number): Promise<DocumentVersionRecord[]> {
    await this.findOne(documentId);
    return this.db
      .select()
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId))
      .orderBy(desc(documentVersions.version));
  }

  async downloadVersion(documentId: number, version: number): Promise<StreamableFile> {
    await this.findOne(documentId);
    const [row] = await this.db
      .select()
      .from(documentVersions)
      .where(
        and(eq(documentVersions.documentId, documentId), eq(documentVersions.version, version)),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Version v${version} not found for document #${documentId}`);
    }

    return this.filesService.getStreamableFile(row.filePath, row.fileName);
  }

  async submit(documentId: number, user: JwtPayload): Promise<DocumentRecord> {
    const doc = await this.findOne(documentId);

    if (doc.ownerId !== user.sub) {
      throw new ForbiddenException('Only the document owner can submit this document for review');
    }

    if (doc.status !== 'DRAFT') {
      throw new BadRequestException(
        `Only DRAFT documents can be submitted for review (current status: ${doc.status})`,
      );
    }

    const versionCountRows = await this.db
      .select({ total: count() })
      .from(documentVersions)
      .where(eq(documentVersions.documentId, documentId));

    if (Number(versionCountRows[0]?.total ?? 0) === 0) {
      throw new BadRequestException(
        'Cannot submit document without at least one uploaded file version',
      );
    }

    return this.db.transaction((tx) => {
      const updated = tx
        .update(documents)
        .set({ status: 'IN_REVIEW', updatedAt: new Date() })
        .where(eq(documents.id, documentId))
        .returning()
        .get();

      this.auditService.recordSync(tx, {
        documentId,
        userId: user.sub,
        action: 'STATUS_CHANGED',
        detail: 'DRAFT -> IN_REVIEW',
      });

      return updated;
    });
  }

  async review(
    documentId: number,
    dto: ReviewDocumentDto,
    user: JwtPayload,
  ): Promise<DocumentRecord> {
    if (user.role !== 'REVIEWER' && user.role !== 'APPROVER') {
      throw new ForbiddenException('Only REVIEWER or APPROVER can review documents');
    }

    const doc = await this.findOne(documentId);

    if (doc.status !== 'IN_REVIEW') {
      throw new BadRequestException(
        `Only IN_REVIEW documents can be reviewed (current status: ${doc.status})`,
      );
    }

    const nextStatus: DocumentStatus = dto.decision === 'approve' ? 'APPROVED' : 'REJECTED';
    const detail = dto.comment
      ? `IN_REVIEW -> ${nextStatus}: ${dto.comment}`
      : `IN_REVIEW -> ${nextStatus}`;

    return this.db.transaction((tx) => {
      const updated = tx
        .update(documents)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(documents.id, documentId))
        .returning()
        .get();

      this.auditService.recordSync(tx, {
        documentId,
        userId: user.sub,
        action: 'STATUS_CHANGED',
        detail,
      });

      return updated;
    });
  }

  async getAuditLogs(documentId: number): Promise<AuditLogRecord[]> {
    await this.findOne(documentId);
    return this.auditService.listByDocument(documentId);
  }

  protected assertOwnerOrApprover(doc: DocumentRecord, user: JwtPayload): void {
    if (doc.ownerId !== user.sub && user.role !== 'APPROVER') {
      throw new ForbiddenException('Only the document owner or an APPROVER can perform this action');
    }
  }
}
