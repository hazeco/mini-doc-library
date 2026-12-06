import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, ValidateIf } from 'class-validator';

export const REVIEW_DECISIONS = ['approve', 'reject'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export class ReviewDocumentDto {
  @ApiProperty({ enum: REVIEW_DECISIONS, example: 'approve' })
  @IsIn(REVIEW_DECISIONS)
  decision: ReviewDecision;

  @ApiPropertyOptional({ example: 'Looks compliant with ISO-9001 section 4.2' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
