/**
 * A real Postgres in memory (PGlite) with every migration applied, for tests of the database code.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { createClient, type Db } from '../../src/lib/db.ts';

export const MIGRATIONS = join(import.meta.dirname, '../../prisma/migrations');

/** Migration folder names, oldest first. */
export const migrationNames = () => readdirSync(MIGRATIONS).filter((f) => !f.includes('.')).sort();

export async function applyMigrations(pg: PGlite, names = migrationNames()) {
  for (const m of names) await pg.exec(readFileSync(join(MIGRATIONS, m, 'migration.sql'), 'utf8'));
}

export async function testDb(): Promise<{ pg: PGlite; db: Db; close: () => Promise<void> }> {
  const pg = new PGlite();
  await applyMigrations(pg);
  const db = createClient({ adapter: new PrismaPGlite(pg) });
  return { pg, db, close: async () => { await db.$disconnect(); await pg.close(); } };
}
