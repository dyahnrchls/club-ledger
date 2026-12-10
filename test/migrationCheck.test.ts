/**
 * The simple-deposits migration keeps every session's money and the club balance: seeded at the
 * schema before it, migrated, compared. scripts/check-other-money.ts runs the same on real data.
 */
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareSnapshots, snapshotAfter, snapshotBefore, type MoneySnapshot, type Query } from '../src/lib/migrationCheck.ts';
import { applyMigrations, migrationNames } from './helpers/pglite.ts';

const MIGRATION = '20261211100000_other_money';
let pg: PGlite;
let q: Query;
let before: MoneySnapshot;
let after: MoneySnapshot;

beforeAll(async () => {
  pg = new PGlite();
  q = async (sql, params) => (await pg.query<Record<string, unknown>>(sql, params as unknown[])).rows;
  const all = migrationNames();
  await applyMigrations(pg, all.slice(0, all.indexOf(MIGRATION)));
  // Shaped like the real 28 Nov: Ronaldo tops up 120k at the session and is paid from the deposit (30k, old style).
  await pg.exec(`
    INSERT INTO "User" VALUES ('u', 'u@example.com', 'U', 'g', now());
    INSERT INTO "Club" ("id", "name") VALUES ('c', 'Club');
    INSERT INTO "Holder" VALUES ('al', 'c', 'Alyssa · transfer'), ('dy', 'c', 'Dyah · transfer');
    INSERT INTO "Player" ("id", "clubId", "name", "type") VALUES ('ronaldo', 'c', 'Ronaldo', 'RECLUB'), ('tia', 'c', 'Tia', 'MEMBER');
    INSERT INTO "Session" ("id", "clubId", "date", "createdById") VALUES ('nov28', 'c', '2026-11-28', 'u'), ('dec5', 'c', '2026-12-05', 'u');
    INSERT INTO "Session" ("id", "clubId", "date", "createdById", "deletedAt") VALUES ('gone', 'c', '2026-11-21', 'u', now());
    INSERT INTO "Attendance" ("id", "sessionId", "playerId", "amount", "holderId", "paidByDeposit", "noShow") VALUES
      ('a1', 'nov28', 'ronaldo', 30000, NULL, true, true),
      ('a2', 'nov28', 'tia', 20000, 'dy', false, false),
      ('a3', 'dec5', 'ronaldo', 30000, NULL, true, false),
      ('a4', 'dec5', 'tia', 20000, 'al', false, false),
      ('a5', 'gone', 'ronaldo', 30000, NULL, true, false);
    INSERT INTO "Expense" ("id", "sessionId", "category", "amount", "holderId") VALUES ('x1', 'nov28', 'GOR', 110000, 'dy'), ('x2', 'dec5', 'GOR', 110000, NULL);
    INSERT INTO "DepositTopup" ("id", "playerId", "holderId", "amount", "paidAt", "sessionId") VALUES
      ('t1', 'ronaldo', 'al', 120000, '2026-11-28', 'nov28'),
      ('t2', 'tia', 'dy', 40000, '2026-12-01', NULL),
      ('t3', 'ronaldo', 'al', 60000, '2026-11-21', 'gone');
    INSERT INTO "Adjustment" ("id", "holderId", "amount", "note", "sessionId") VALUES ('j1', 'al', -10000, 'Difference to the notes', 'dec5'), ('j2', 'al', 500000, 'Opening balance', NULL);
    INSERT INTO "Outflow" ("id", "holderId", "amount", "note") VALUES ('o1', 'dy', 200000, 'Bengkel');
  `);
  before = await snapshotBefore(q);
  await applyMigrations(pg, all.slice(all.indexOf(MIGRATION)));
  after = await snapshotAfter(q);
}, 60_000);

afterAll(async () => pg?.close());

describe('simple-deposits migration', () => {
  it('keeps every session’s money and the club balance', () => {
    const result = compareSnapshots(before, after);
    expect(result.lines).toEqual([
      '✓ Sat, 28 Nov 2026  Rp 30.000 → Rp 30.000', // 20k − 110k + 120k deposit
      '✓ Sat, 5 Dec 2026  -Rp 100.000 → -Rp 100.000',
      '✓ Club balance  Rp 270.000 → Rp 270.000', // + 500k opening + 40k loose top-up − 200k out
    ]);
    expect(result.ok).toBe(true);
  });

  it('top-ups became deposits in their session, deposit rows have no amount', async () => {
    expect(await q(`SELECT "id", "kind", "amount", "playerId", "sessionId", "note", to_char("at", 'YYYY-MM-DD') AS "at" FROM "Adjustment" WHERE "kind" = 'DEPOSIT' ORDER BY "id"`)).toEqual([
      { id: 'dep_t1', kind: 'DEPOSIT', amount: 120000, playerId: 'ronaldo', sessionId: 'nov28', note: 'Deposit', at: '2026-11-28' },
      { id: 'dep_t2', kind: 'DEPOSIT', amount: 40000, playerId: 'tia', sessionId: null, note: 'Deposit', at: '2026-12-01' },
      { id: 'dep_t3', kind: 'DEPOSIT', amount: 60000, playerId: 'ronaldo', sessionId: 'gone', note: 'Deposit', at: '2026-11-21' },
    ]);
    expect(await q(`SELECT "id" FROM "Attendance" WHERE "paidByDeposit" AND "amount" <> 0`)).toEqual([]);
    expect(await q(`SELECT to_regclass('"DepositTopup"') AS t`)).toEqual([{ t: null }]);
  });

  it('would catch a difference', () => {
    const changed = structuredClone(after);
    changed.clubs['c']!.sessions['dec5']!.total += 1;
    changed.clubs['c']!.balance += 1;
    const result = compareSnapshots(before, changed);
    expect(result).toMatchObject({ ok: false, differences: 2 });
    expect(result.lines.filter((l) => l.startsWith('✗'))).toHaveLength(2);
    delete changed.clubs['c']!.sessions['nov28'];
    expect(compareSnapshots(before, changed).lines).toContain('✗ Sat, 28 Nov 2026  Rp 30.000 → missing');
  });
});
