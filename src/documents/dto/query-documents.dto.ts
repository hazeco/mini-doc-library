import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { DOCUMENT_STATUSES } from '../../db/db.types.js';
import type { DocumentStatus } from '../../db/db.types.js';

export class QueryDocumentsDto {
  @ApiPropertyOptional({ description: 'Search keyword matched against title or tags' })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({ example: 'SOP' })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional({ enum: DOCUMENT_STATUSES })
  @IsOptional()
  @IsIn(DOCUMENT_STATUSES)
  status?: DocumentStatus;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 10;
}
