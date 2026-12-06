import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '../../db/db.types.js';

export const ROLES_KEY = 'roles';

/**
 * Declares which user roles are allowed to access a controller or route handler.
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
