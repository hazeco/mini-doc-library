import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';

export class CreateDocumentDto {
  @ApiProperty({ example: 'ISO-9001 Quality Manual' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiPropertyOptional({ example: 'Core quality management procedures' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: 'SOP' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional({ example: 'iso,quality,ops', description: 'Comma-separated tags' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(500)
  tags?: string;
}
