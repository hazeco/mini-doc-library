import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { DbModule } from '../db/db.module.js';
import { FilesModule } from '../files/files.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';

@Module({
  imports: [DbModule, AuditModule, FilesModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
