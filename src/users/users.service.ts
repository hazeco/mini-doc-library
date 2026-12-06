import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB_TOKEN } from '../db/db.types.js';
import type { DrizzleDb, UserRole } from '../db/db.types.js';
import { users } from '../db/schema.js';

export interface SafeUser {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  createdAt: Date;
}

export interface UserWithPassword extends SafeUser {
  password: string;
}

@Injectable()
export class UsersService {
  constructor(@Inject(DB_TOKEN) private readonly db: DrizzleDb) {}

  async findById(id: number): Promise<SafeUser> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    if (!row) {
      throw new NotFoundException(`User #${id} not found`);
    }

    return this.toSafeUser(row);
  }

  async findByEmailWithPassword(email: string): Promise<UserWithPassword | null> {
    const normalized = email.trim().toLowerCase();
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, normalized))
      .limit(1);

    if (!row) return null;

    return {
      ...this.toSafeUser(row),
      password: row.password,
    };
  }

  async createUser(input: {
    email: string;
    passwordHash: string;
    name: string;
    role?: UserRole;
  }): Promise<SafeUser> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const [created] = await this.db
      .insert(users)
      .values({
        email: normalizedEmail,
        password: input.passwordHash,
        name: input.name.trim(),
        role: input.role ?? 'USER',
      })
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      });

    return this.toSafeUser(created);
  }

  async updateRole(userId: number, role: UserRole): Promise<SafeUser> {
    const [updated] = await this.db
      .update(users)
      .set({ role })
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        createdAt: users.createdAt,
      });

    if (!updated) {
      throw new NotFoundException(`User #${userId} not found`);
    }

    return this.toSafeUser(updated);
  }

  private toSafeUser(row: {
    id: number;
    email: string;
    name: string;
    role: string;
    createdAt: Date;
  }): SafeUser {
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role as UserRole,
      createdAt: row.createdAt,
    };
  }
}
