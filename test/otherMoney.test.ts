/**
 * Other money (deposit, chip in, other) against a real Postgres: counted once in its session,
 * one audit row per change, and Undo puts it back.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.ts';
import { addChipIns, addOther, deleteOther, parseOtherForm } from '../src/lib/otherOps.ts';
import { moveEntries, undo } from '../src/lib/sessionOps.ts';
import { clubBalanceSql } from '../src/lib/ledger.ts';
import { summarizeSession } from '../src/money.ts';
import { toMoneySession } from '../src/lib/sort.ts';
import { testDb } from './helpers/pglite.ts';

let db: Db;
let close: () => Promise<void>;
const actor = { userId: 'u', clubId: 'club' };

beforeAll(async () => {
  ({ db, close } = await testDb());
  await db.user.create({ data: { id: 'u', email: 'u@example.com', name: 'Dyah', googleId: 'g' } });
  await db.club.create({ data: { id: 'club', name: 'Club' } });
  await db.holder.createMany({ data: [{ id: 'dy', clubId: 'club', name: 'Dyah · transfer' }, { id: 'al', clubId: 'club', name: 'Alyssa · transfer' }] });
  await db.player.createMany({
    data: [
      { id: 'ronaldo', clubId: 'club', name: 'Ronaldo', type: 'RECLUB' },
      { id: 'tia', clubId: 'club', name: 'Tia', type: 'MEMBER' },
    ],
  });
}, 60_000);

afterAll(async () => close?.());

beforeEach(async () => {
  await db.auditLog.deleteMany();
  await db.adjustment.deleteMany();
  await db.attendance.deleteMany();
  await db.session.deleteMany();
  await db.session.createMany({
    data: [
      { id: 'w1', clubId: 'club', date: new Date('2026-11-28'), createdById: 'u' },
      { id: 'w2', clubId: 'club', date: new Date('2026-12-05'), createdById: 'u' },
    ],
  });
  await db.attendance.createMany({
    data: [
      { id: 'r1', sessionId: 'w1', playerId: 'ronaldo', amount: 30_000 },
      { id: 't1', sessionId: 'w1', playerId: 'tia', amount: 20_000, holderId: 'dy' },
      { id: 'r2', sessionId: 'w2', playerId: 'ronaldo', amount: 30_000 },
      { id: 't2', sessionId: 'w2', playerId: 'tia', amount: 20_000, holderId: 'dy' },
    ],
  });
});

const net = async (sessionId: string) => {
  const s = await db.session.findUniqueOrThrow({ where: { id: sessionId }, include: { attendance: true, expenses: true, adjustments: true } });
  return summarizeSession(toMoneySession(s.id, '', s.attendance, s.expenses, null, s.adjustments)).net;
};
const deposit = parseOtherForm({ kind: 'DEPOSIT', amount: '120k', holderId: 'al', playerId: 'ronaldo', weeks: '4' });

describe('a deposit counts once', () => {
  it('as income of the session where it is paid; later weeks add 0', async () => {
    if (!deposit.ok) throw new Error(deposit.error);
    const { summary } = await addOther(db, actor, 'w1', deposit.data);
    expect(summary).toBe('Added Deposit from Ronaldo Rp 120.000 · Ronaldo is paid by deposit today');
    // Ronaldo was unsorted on w1: now paid by deposit, no amount. Next week the organizer moves him too.
    expect(await db.attendance.findUnique({ where: { id: 'r1' } })).toMatchObject({ paidByDeposit: true, holderId: null, amount: 0 });
    await moveEntries(db, actor, 'w2', ['r2'], { kind: 'deposit' });
    expect(await db.attendance.findUnique({ where: { id: 'r2' } })).toMatchObject({ paidByDeposit: true, amount: 0 });

    expect(await net('w1')).toBe(20_000 + 120_000);
    expect(await net('w2')).toBe(20_000); // the deposit-paid row adds 0
    expect((await clubBalanceSql('club', db)).total).toBe(20_000 + 120_000 + 20_000);
    expect((await db.auditLog.findMany()).map((a) => a.action)).toEqual(['other.add', 'attendance.move']);
  });

  it('moving out of Paid by deposit charges their price again', async () => {
    await moveEntries(db, actor, 'w2', ['r2'], { kind: 'deposit' });
    await moveEntries(db, actor, 'w2', ['r2'], { kind: 'holder', holderId: 'dy' });
    expect(await db.attendance.findUnique({ where: { id: 'r2' } })).toMatchObject({ paidByDeposit: false, holderId: 'dy', amount: 30_000 });
  });

  it('undo takes the deposit away and puts Ronaldo back in Not sorted with his fee', async () => {
    if (!deposit.ok) throw new Error(deposit.error);
    const { auditId } = await addOther(db, actor, 'w1', deposit.data);
    await undo(db, actor, auditId, new Date());
    expect(await db.adjustment.count()).toBe(0);
    expect(await db.attendance.findUnique({ where: { id: 'r1' } })).toMatchObject({ paidByDeposit: false, holderId: null, amount: 30_000 });
  });

  it('someone already sorted stays where they are', async () => {
    const tia = parseOtherForm({ kind: 'DEPOSIT', amount: '80000', holderId: 'dy', playerId: 'tia' });
    if (!tia.ok) throw new Error(tia.error);
    const { summary } = await addOther(db, actor, 'w1', tia.data);
    expect(summary).toBe('Added Deposit from Tia Rp 80.000');
    expect(await db.attendance.findUnique({ where: { id: 't1' } })).toMatchObject({ holderId: 'dy', amount: 20_000 });
  });
});

describe('chip in and other', () => {
  it('a chip in is income from that organizer; delete + undo restores it exactly', async () => {
    const chip = parseOtherForm({ kind: 'CHIP_IN', amount: '10.000', holderId: 'al' });
    if (!chip.ok) throw new Error(chip.error);
    expect(chip.data.note).toBe('Chip in');
    await addOther(db, actor, 'w1', chip.data);
    const row = (await db.adjustment.findFirst())!;
    expect(row).toMatchObject({ kind: 'CHIP_IN', amount: 10_000, holderId: 'al', sessionId: 'w1' });
    const { auditId, summary } = await deleteOther(db, actor, 'w1', row.id);
    expect(summary).toBe('Removed chip in from Alyssa');
    await undo(db, actor, auditId, new Date());
    expect(await db.adjustment.findFirst()).toEqual(row);
  });

  it('an Other line can be money out of the session', async () => {
    const out = parseOtherForm({ kind: 'OTHER', amount: '−15k', holderId: 'dy', note: '  Ball  money ' });
    expect(out).toEqual({ ok: true, data: { kind: 'OTHER', amount: -15_000, holderId: 'dy', playerId: null, weeks: null, note: 'Ball money' } });
    if (!out.ok) return;
    await addOther(db, actor, 'w2', out.data);
    expect(await net('w2')).toBe(20_000 - 15_000);
  });
});

describe('parseOtherForm', () => {
  it.each([
    [{ kind: 'GIFT', amount: '1', holderId: 'h' }, 'Pick Deposit'],
    [{ kind: 'OTHER', amount: 'abc', holderId: 'h', note: 'x' }, 'Enter the amount'],
    [{ kind: 'OTHER', amount: '0', holderId: 'h', note: 'x' }, 'Enter the amount'],
    [{ kind: 'OTHER', amount: '999999999', holderId: 'h', note: 'x' }, 'too large'],
    [{ kind: 'DEPOSIT', amount: '-10k', holderId: 'h', playerId: 'p' }, 'without a minus'],
    [{ kind: 'CHIP_IN', amount: '10k' }, 'who is chipping in'],
    [{ kind: 'DEPOSIT', amount: '10k', holderId: 'h' }, 'who paid the deposit'],
    [{ kind: 'DEPOSIT', amount: '10k', holderId: 'h', playerId: 'p', weeks: '1.5' }, 'Weeks'],
    [{ kind: 'DEPOSIT', amount: '10k', holderId: 'h', playerId: 'p', weeks: '60' }, 'Weeks'],
    [{ kind: 'OTHER', amount: '10k', holderId: 'h' }, 'Say what it was'],
    [{ kind: 'OTHER', amount: '10k', holderId: 'h', note: 'x'.repeat(61) }, 'under 60'],
  ])('%o', (input, message) => {
    const r = parseOtherForm(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(message);
  });

  it('weeks are optional', () => {
    const r = parseOtherForm({ kind: 'DEPOSIT', amount: '60k', holderId: 'h', playerId: 'p', weeks: ' ' });
    expect(r).toMatchObject({ ok: true, data: { weeks: null, note: 'Deposit' } });
  });
});

describe('chip in to reach the target', () => {
  it('custom amounts are saved per organizer in one logged change; one Undo takes them all back', async () => {
    const { auditId, summary } = await addChipIns(db, actor, 'w2', [
      { holderId: 'al', amount: 10_000 },
      { holderId: 'dy', amount: 20_000 },
    ]);
    expect(summary).toBe('Chip in: Alyssa Rp 10.000, Dyah Rp 20.000');
    expect(await db.adjustment.findMany({ select: { kind: true, holderId: true, amount: true }, orderBy: { holderId: 'asc' } })).toEqual([
      { kind: 'CHIP_IN', holderId: 'al', amount: 10_000 },
      { kind: 'CHIP_IN', holderId: 'dy', amount: 20_000 },
    ]);
    expect(await net('w2')).toBe(20_000 + 30_000);
    expect(await db.auditLog.count()).toBe(1);
    await undo(db, actor, auditId, new Date());
    expect(await db.adjustment.count()).toBe(0);
  });

  it('refuses nothing to add, a stranger’s account or a bad amount', async () => {
    await expect(addChipIns(db, actor, 'w2', [])).rejects.toThrow('at least one');
    await expect(addChipIns(db, actor, 'w2', [{ holderId: 'nope', amount: 1 }])).rejects.toThrow('isn’t part');
    await expect(addChipIns(db, actor, 'w2', [{ holderId: 'al', amount: 0 }])).rejects.toThrow('more than 0');
  });
});
