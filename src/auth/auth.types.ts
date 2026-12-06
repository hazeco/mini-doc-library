import type { Request } from 'express';
import type { UserRole } from '../db/db.types.js';

export interface JwtPayload {
  sub: number;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user: JwtPayload;
}
