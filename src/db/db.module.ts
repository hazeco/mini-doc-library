import { Module } from '@nestjs/common';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';

@Module({
  providers: [{ provide: 'DB', useFactory: () => drizzle(new Database('dev.db')) }],
  exports: ['DB'],
})
export class DbModule {}