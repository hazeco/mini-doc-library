import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { USER_ROLES } from '../../db/db.types.js';
import type { UserRole } from '../../db/db.types.js';

export class UpdateRoleDto {
  @ApiProperty({ enum: USER_ROLES, example: 'REVIEWER' })
  @IsIn(USER_ROLES)
  role: UserRole;
}
