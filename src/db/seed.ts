import { Database } from 'bun:sqlite';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { users } from './schema.js';

/**
 * Seeds an initial APPROVER account so roles can be managed via PATCH /users/:id/role
 * without manually editing the database. Safe to run multiple times (idempotent).
 */
async function seed() {
  const db = drizzle(new Database('dev.db'));
  const email = process.env.SEED_APPROVER_EMAIL ?? 'approver@example.com';
  const password = process.env.SEED_APPROVER_PASSWORD ?? 'Approver123!';
  const name = process.env.SEED_APPROVER_NAME ?? 'Initial Approver';

  const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    console.log(`Seed skipped: ${email} already exists (role: ${existing.role})`);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await db.insert(users).values({
    email,
    password: passwordHash,
    name,
    role: 'APPROVER',
  });

  console.log(`Seeded APPROVER account: ${email}`);
}

await seed();
