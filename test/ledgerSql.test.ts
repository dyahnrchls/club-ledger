/**
 * The pages add money up in SQL (src/lib/ledger.ts); src/money.ts stays the source of truth.
 * This runs both on the same data in a real Postgres (PGlite, in memory) and checks they agree.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PrismaPGlite } from 'pglite-prisma-adapter';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type Db } from '../src/lib/db.ts';
import { clubBalanceSql, clubLedger, depositBalancesSql } from '../src/lib/ledger.ts';
import { attendanceCounts } from '../src/lib/players.ts';
import { playerStats } from '../src/attendance.ts';
import { clubBalance, depositBalances } from '../src/money.ts';

let pg: PGlite;
let db: Db;

const CLUB = 'club';
const OTHER = 'other';

beforeAll(async () => {
  pg = new PGlite();
  const dir = join(import.meta.dirname, '../prisma/migrations');
  for (const m of readdirSync(dir).filter((f) => !f.includes('.')).sort()) {
    await pg.exec(readFileSync(join(dir, m, 'migration.sql'), 'utf8'));
  }
  db = createClient({ adapter: new PrismaPGlite(pg) });
  await seed(db);
}, 60_000);

afterAll(async () => {
  await db?.$disconnect();
  await pg?.close();
});

async function seed(db: Db) {
  await db.user.create({ data: { id: 'u', email: 'u@example.com', name: 'U', googleId: 'g' } });
  await db.club.createMany({ data: [{ id: CLUB, name: 'Club' }, { id: OTHER, name: 'Other club' }] });
  await db.holder.createMany({
    data: [
      { id: 'andi', clubId: CLUB, name: 'Andi · transfer' },
      { id: 'sinta', clubId: CLUB, name: 'Sinta · transfer' },
      { id: 'cash', clubId: CLUB, name: 'Cash' },
      { id: 'idle', clubId: CLUB, name: 'Nobody used this' },
      { id: 'x', clubId: OTHER, name: 'Other club cash' },
    ],
  });
  const players = ['tia', 'bagas', 'rio', 'nabila', 'budi'];
  await db.player.createMany({
    data: [...players.map((id) => ({ id, clubId: CLUB, name: id, type: id === 'tia' ? ('MEMBER' as const) : ('RECLUB' as const) })), { id: 'stranger', clubId: OTHER, name: 'stranger' }],
  });

  const session = (id: string, date: string, clubId = CLUB, deletedAt: Date | null = null) =>
    db.session.create({ data: { id, clubId, date: new Date(date), createdById: 'u', deletedAt } });
  await session('s1', '2026-11-07');
  await session('s2', '2026-11-14');
  await session('s3', '2026-11-21');
  await session('gone', '2026-11-28', CLUB, new Date()); // deleted: must not count
  await session('elsewhere', '2026-11-21', OTHER);

  type Row = { s: string; p: string; amount: number; holderId?: string; deposit?: boolean; noShow?: boolean };
  const rows: Row[] = [
    { s: 's1', p: 'tia', amount: 20_000, holderId: 'andi' },
    { s: 's1', p: 'bagas', amount: 30_000, holderId: 'sinta' },
    { s: 's1', p: 'rio', amount: 30_000, deposit: true },
    { s: 's1', p: 'nabila', amount: 30_000 }, // came, not sorted yet: unpaid
    { s: 's2', p: 'tia', amount: 20_000, holderId: 'cash' },
    { s: 's2', p: 'bagas', amount: 30_000, holderId: 'andi', noShow: true }, // paid, didn't come
    { s: 's2', p: 'rio', amount: 30_000, deposit: true },
    { s: 's2', p: 'budi', amount: 30_000, noShow: true }, // didn't come, didn't pay
    { s: 's3', p: 'tia', amount: 20_000, holderId: 'sinta' },
    { s: 's3', p: 'nabila', amount: 35_000, holderId: 'andi' },
    { s: 'gone', p: 'tia', amount: 20_000, holderId: 'andi' },
    { s: 'gone', p: 'rio', amount: 30_000, deposit: true },
    { s: 'elsewhere', p: 'stranger', amount: 30_000, holderId: 'x' },
  ];
  await db.attendance.createMany({
    data: rows.map((r) => ({
      sessionId: r.s,
      playerId: r.p,
      amount: r.amount,
      holderId: r.holderId ?? null,
      paidByDeposit: r.deposit ?? false,
      noShow: r.noShow ?? false,
    })),
  });

  await db.expense.createMany({
    data: [
      { sessionId: 's1', category: 'GOR', amount: 110_000, holderId: 'andi' },
      { sessionId: 's2', category: 'GOR', amount: 110_000, holderId: 'sinta' },
      { sessionId: 's3', category: 'Photographer', amount: 50_000, holderId: 'cash' },
      { sessionId: 'gone', category: 'GOR', amount: 110_000, holderId: 'andi' },
      { sessionId: 'elsewhere', category: 'GOR', amount: 110_000, holderId: 'x' },
      { sessionId: null, category: 'Not tied to a session', amount: 9_000, holderId: 'cash' }, // the ledger only reads session expenses
    ],
  });
  await db.depositTopup.createMany({
    data: [
      { playerId: 'rio', holderId: 'andi', amount: 120_000, sessionId: 's1' },
      { playerId: 'tia', holderId: 'cash', amount: 40_000 },
      { playerId: 'stranger', holderId: 'x', amount: 60_000 },
    ],
  });
  await db.depositCorrection.createMany({
    data: [
      { playerId: 'rio', amount: -15_000, note: 'Checked with Rio', actorId: 'u' },
      { playerId: 'nabila', amount: 30_000, note: 'Paid ahead, never written down', actorId: 'u' },
      { playerId: 'stranger', amount: 5_000, note: 'other club', actorId: 'u' },
    ],
  });
  await db.transfer.createMany({
    data: [
      { fromId: 'andi', toId: 'sinta', amount: 100_000 },
      { fromId: 'cash', toId: 'andi', amount: 15_000 },
    ],
  });
  await db.outflow.createMany({ data: [{ holderId: 'sinta', amount: 25_000, note: 'Shuttlecocks' }, { holderId: 'x', amount: 1, note: 'other club' }] });
  await db.adjustment.createMany({
    data: [
      { holderId: 'cash', amount: 500_000, note: 'Opening balance' },
      { holderId: 'andi', amount: -12_000, note: 'Correction', sessionId: 's2' },
      { holderId: 'sinta', amount: 10_000, note: 'Chip-in', sessionId: 's3' },
      { holderId: 'andi', amount: 99_000, note: 'On a deleted session', sessionId: 'gone' },
      { holderId: 'x', amount: 7, note: 'other club' },
    ],
  });
}

describe('SQL sums match src/money.ts', () => {
  it('club balance and per-holder totals equal clubBalance()', async () => {
    const expected = clubBalance(await clubLedger(CLUB, db));
    const actual = await clubBalanceSql(CLUB, db);
    expect(actual).toEqual(expected);
    // Sanity check that the data exercises real numbers, worked out by hand.
    expect(expected.total).toBe(20_000 + 30_000 + 20_000 + 30_000 + 20_000 + 35_000 - 270_000 + 160_000 - 25_000 + 500_000 - 12_000 + 10_000);
  });

  it('deposit balances equal depositBalances()', async () => {
    const expected = depositBalances(await clubLedger(CLUB, db));
    expect(await depositBalancesSql(CLUB, db)).toEqual(expected);
    // Rio: 120k − 30k − 30k (the deleted session's use is given back) − 15k correction. Nabila: a correction only.
    expect(expected).toEqual({ rio: 45_000, tia: 40_000, nabila: 30_000 });
  });

  it('player counts equal playerStats()', async () => {
    const sessions = (await clubLedger(CLUB, db)).flatMap((e) => (e.kind === 'SESSION' ? [e.session] : []));
    const counts = await attendanceCounts(CLUB, db);
    for (const id of ['tia', 'bagas', 'rio', 'nabila', 'budi']) {
      const { sessions: n, firstSeen, lastSeen } = playerStats(id, sessions);
      expect(counts.get(id) ?? { sessions: 0, firstSeen: null, lastSeen: null }, id).toEqual({ sessions: n, firstSeen, lastSeen });
    }
    expect(counts.get('tia')).toEqual({ sessions: 3, firstSeen: '2026-11-07', lastSeen: '2026-11-21' });
  });
});
