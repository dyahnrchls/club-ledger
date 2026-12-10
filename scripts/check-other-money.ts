/**
 * Before deploying the simple-deposits migration: proves it keeps every session's money and the
 * club balance the same, on a copy of the real data. Never writes to the database it reads.
 *
 *   node --env-file=.env scripts/check-other-money.ts
 *
 * 1. Reads every table of DATABASE_URL (read-only) and the migrations it already has.
 * 2. Rebuilds that in an in-memory Postgres (PGlite) and takes the "before" numbers.
 * 3. Applies the migrations not deployed yet (prisma/migrations) to the copy, takes "after".
 * 4. Prints both side by side. Exits with 1 on any difference.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PrismaClient } from '@prisma/client';
import { compareSnapshots, snapshotAfter, snapshotBefore, type Query } from '../src/lib/migrationCheck.ts';
import { MIGRATIONS, migrationNames } from '../test/helpers/pglite.ts';

const source = new PrismaClient();
const copy = new PGlite();
const q: Query = async (sql, params) => (await copy.query<Record<string, unknown>>(sql, params as unknown[])).rows;

try {
  // ---- 1. What the real database has ----
  const applied = (
    await source.$queryRawUnsafe<{ migration_name: string }[]>(
      `SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`,
    )
  ).map((m) => m.migration_name);
  const local = migrationNames();
  const unknown = applied.filter((m) => !local.includes(m));
  if (unknown.length) throw new Error(`The database has migrations this checkout doesn't: ${unknown.join(', ')}`);
  const pending = local.filter((m) => !applied.includes(m));
  console.log(`Deployed: ${applied.length} migrations. To check: ${pending.join(', ') || 'none'}`);

  // ---- 2. The copy, as it is today ----
  for (const m of applied) await copy.exec(readFileSync(join(MIGRATIONS, m, 'migration.sql'), 'utf8'));
  const tables = (
    await source.$queryRawUnsafe<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`,
    )
  ).map((t) => t.table_name);
  await copy.exec(`SET session_replication_role = replica`); // load in any order: foreign keys checked by the source already
  let rowCount = 0;
  for (const table of tables) {
    const rows = await source.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT * FROM "${table}"`);
    for (const row of rows) {
      const cols = Object.keys(row);
      const values = cols.map((c) => {
        const v = row[c];
        return v instanceof Date ? v.toISOString() : v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
      });
      await copy.query(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, values);
    }
    rowCount += rows.length;
  }
  await copy.exec(`SET session_replication_role = DEFAULT`);
  console.log(`Copied ${rowCount} rows from ${tables.length} tables.\n`);
  const before = await snapshotBefore(q);

  // ---- 3. The copy, after the migrations ----
  for (const m of pending) await copy.exec(readFileSync(join(MIGRATIONS, m, 'migration.sql'), 'utf8'));
  const after = await snapshotAfter(q);

  // ---- 4. Side by side ----
  const result = compareSnapshots(before, after);
  for (const line of result.lines) console.log(line);
  const [{ deposits }] = (await q(`SELECT COUNT(*)::int AS deposits FROM "Adjustment" WHERE "kind" = 'DEPOSIT'`)) as [{ deposits: number }];
  const [{ zeroed }] = (await q(`SELECT COUNT(*)::int AS zeroed FROM "Attendance" WHERE "paidByDeposit" AND "amount" = 0`)) as [{ zeroed: number }];
  console.log(`\n${deposits} deposits are now Other money; ${zeroed} "Paid by deposit" rows have no amount.`);
  if (!result.ok) {
    console.error(`\n${result.differences} difference${result.differences === 1 ? '' : 's'}. Don't deploy.`);
    process.exitCode = 1;
  } else {
    console.log('\nNo differences: every session and the club balance are unchanged.');
  }
} finally {
  await source.$disconnect();
  await copy.close();
}
