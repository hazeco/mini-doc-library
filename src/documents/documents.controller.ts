import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { createUploadMulterOptions } from '../files/files.constants.js';
import { DocumentsService } from './documents.service.js';
import { CreateDocumentDto } from './dto/create-document.dto.js';
import { QueryDocumentsDto } from './dto/query-documents.dto.js';
import { ReviewDocumentDto } from './dto/review-document.dto.js';
import { UpdateDocumentDto } from './dto/update-document.dto.js';

@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new document (starts as DRAFT)' })
  create(@Body() dto: CreateDocumentDto, @Req() req: AuthenticatedRequest) {
    return this.documentsService.create(dto, req.user);
  }

  @Get()
  @ApiOperation({ summary: 'Search, filter, and paginate documents' })
  findAll(@Query() query: QueryDocumentsDto) {
    return this.documentsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single document by ID' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.documentsService.findOne(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update document metadata (owner or APPROVER; DRAFT/REJECTED only)' })
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateDocumentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.documentsService.update(id, dto, req.user);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a document (owner or APPROVER only)' })
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: AuthenticatedRequest) {
    return this.documentsService.remove(id, req.user);
  }

  @Post(':id/versions')
  @UseInterceptors(FileInterceptor('file', createUploadMulterOptions()))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOperation({
    summary: 'Upload a new file version (PDF/DOC/DOCX/TXT/MD/PNG/JPG, max 10MB)',
  })
  uploadVersion(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.documentsService.uploadVersion(id, file, req.user);
  }

  @Get(':id/versions')
  @ApiOperation({ summary: 'List all file versions of a document' })
  listVersions(@Param('id', ParseIntPipe) id: number) {
    return this.documentsService.listVersions(id);
  }

  @Get(':id/versions/:version/download')
  @ApiOperation({ summary: 'Download a specific file version of a document' })
  downloadVersion(
    @Param('id', ParseIntPipe) id: number,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.documentsService.downloadVersion(id, version);
  }

  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit a DRAFT document for review (owner only, requires >= 1 version)' })
  submit(@Param('id', ParseIntPipe) id: number, @Req() req: AuthenticatedRequest) {
    return this.documentsService.submit(id, req.user);
  }

  @Post(':id/review')
  @HttpCode(HttpStatus.OK)
  @Roles('REVIEWER', 'APPROVER')
  @ApiOperation({ summary: 'Approve or reject an IN_REVIEW document (REVIEWER or APPROVER only)' })
  review(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReviewDocumentDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.documentsService.review(id, dto, req.user);
  }

  @Get(':id/audit')
  @ApiOperation({ summary: 'List audit logs for a document' })
  getAuditLogs(@Param('id', ParseIntPipe) id: number) {
    return this.documentsService.getAuditLogs(id);
  }
}
