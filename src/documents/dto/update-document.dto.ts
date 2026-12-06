import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';

export class UpdateDocumentDto {
  @ApiPropertyOptional({ example: 'ISO-9001 Quality Manual (Rev 2)' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ example: 'Updated procedures for 2026' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'SOP' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional({ example: 'iso,quality,2026', description: 'Comma-separated tags' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  tags?: string;
}
