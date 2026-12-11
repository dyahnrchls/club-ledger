/**
 * Phase 4, the full lists: month totals equal the sum of their sessions, and money out lowers the
 * club balance by exactly its amount (add, edit, delete, and each Undo).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/lib/db.ts';
import { clubBalanceSql, clubLedger } from '../src/lib/ledger.ts';
import { addMoneyOut, deleteMoneyOut, editMoneyOut, groupMoneyOut, moneyOutByMonth, moneyOutSuggestions, parseMoneyOutForm } from '../src/lib/moneyOut.ts';
import { groupByMonth, monthRange, parseMonth, sessionMonths, sessionRows } from '../src/lib/sessionMonths.ts';
import { undo } from '../src/lib/sessionOps.ts';
import { describe as describeRow } from '../src/lib/history.ts';
import { summarizeSession } from '../src/money.ts';
import { testDb } from './helpers/pglite.ts';

let db: Db;
let close: () => Promise<void>;
const actor = { userId: 'u', clubId: 'club' };
const stranger = { userId: 'u', clubId: 'other' };

beforeAll(async () => {
  ({ db, close } = await testDb());
  await db.user.create({ data: { id: 'u', email: 'u@example.com', name: 'Dyah', googleId: 'g' } });
  await db.club.createMany({ data: [{ id: 'club', name: 'Club' }, { id: 'other', name: 'Other' }] });
  await db.holder.createMany({ data: [{ id: 'dy', clubId: 'club', name: 'Dyah · transfer' }] });
  await db.player.createMany({
    data: ['a', 'b', 'c'].map((id) => ({ id, clubId: 'club', name: id.toUpperCase(), type: 'MEMBER' as const })),
  });
  // Oct: one session. Nov: three, one deleted. Dec: one, with a deposit row and other money.
  await db.session.createMany({
    data: [
      { id: 'o3', clubId: 'club', date: new Date('2026-10-31'), createdById: 'u', status: 'CLOSED' },
      { id: 'n7', clubId: 'club', date: new Date('2026-11-07'), createdById: 'u', status: 'CLOSED' },
      { id: 'n14', clubId: 'club', date: new Date('2026-11-14'), createdById: 'u', status: 'CLOSED' },
      { id: 'n21', clubId: 'club', date: new Date('2026-11-21'), createdById: 'u', deletedAt: new Date() },
      { id: 'd5', clubId: 'club', date: new Date('2026-12-05'), createdById: 'u' },
    ],
  });
  const row = (id: string, sessionId: string, playerId: string, amount: number, holderId: string | null, paidByDeposit = false) => ({
    id,
    sessionId,
    playerId,
    amount,
    holderId,
    paidByDeposit,
  });
  await db.attendance.createMany({
    data: [
      row('1', 'o3', 'a', 20_000, 'dy'),
      row('2', 'o3', 'b', 30_000, 'dy'),
      row('3', 'n7', 'a', 20_000, 'dy'),
      row('4', 'n14', 'a', 20_000, 'dy'),
      row('5', 'n14', 'b', 30_000, null), // not sorted yet: nothing collected
      row('6', 'n21', 'a', 20_000, 'dy'), // deleted session
      row('7', 'd5', 'a', 0, null, true), // paid by deposit: adds 0
      row('8', 'd5', 'c', 25_000, 'dy'),
    ],
  });
  await db.expense.createMany({
    data: [
      { sessionId: 'o3', category: 'GOR', amount: 40_000 },
      { sessionId: 'n7', category: 'GOR', amount: 15_000 },
      { sessionId: 'n14', category: 'GOR', amount: 15_000 },
      { sessionId: 'n21', category: 'GOR', amount: 15_000 },
      { sessionId: 'd5', category: 'GOR', amount: 15_000 },
    ],
  });
  await db.adjustment.createMany({
    data: [
      { sessionId: 'n7', holderId: 'dy', amount: 10_000, note: 'Chip in', kind: 'CHIP_IN' },
      { sessionId: 'd5', holderId: 'dy', amount: -5_000, note: 'Shuttle', kind: 'OTHER' },
      { holderId: 'dy', amount: 1_000_000, note: 'Opening balance' },
    ],
  });
}, 60_000);

afterAll(async () => close?.());

beforeEach(async () => {
  await db.auditLog.deleteMany();
  await db.outflow.deleteMany();
});

describe('sessions by month', () => {
  it('month totals equal the sum of their sessions, computed in full by src/money.ts', async () => {
    const months = await sessionMonths(db, 'club');
    expect(months).toEqual([
      { month: '2026-12', count: 1, net: 25_000 - 15_000 - 5_000 },
      { month: '2026-11', count: 2, net: 20_000 - 15_000 + 10_000 + 20_000 - 15_000 },
      { month: '2026-10', count: 1, net: 50_000 - 40_000 },
    ]);

    // The reference: every session summarized by src/money.ts, added up per month.
    const nets = (await clubLedger('club', db)).flatMap((e) => (e.kind === 'SESSION' ? [{ date: e.session.date, net: summarizeSession(e.session).net }] : []));
    expect(groupByMonth(nets)).toEqual(months);

    for (const m of months) {
      const rows = await sessionRows(db, 'club', { month: m.month });
      expect(rows).toHaveLength(m.count);
      expect(rows.reduce((a, r) => a + r.net, 0)).toBe(m.net);
    }
  });

  it('a month’s sessions: newest first, with players and status; the latest few for Home', async () => {
    expect(await sessionRows(db, 'club', { month: '2026-11' })).toEqual([
      { id: 'n14', date: '2026-11-14', status: 'CLOSED', players: 2, net: 5_000 },
      { id: 'n7', date: '2026-11-07', status: 'CLOSED', players: 1, net: 15_000 },
    ]);
    // The latest few (Home) have the same nets as their month, the newest included.
    expect((await sessionRows(db, 'club', { take: 2 })).map((r) => [r.id, r.net])).toEqual([
      ['d5', 25_000 - 15_000 - 5_000],
      ['n14', 5_000],
    ]);
    expect(await sessionRows(db, 'club', { month: '2026-01' })).toEqual([]);
    expect(await sessionMonths(db, 'other')).toEqual([]);
  });

  it('months from the URL', () => {
    expect(parseMonth('2026-11')).toBe('2026-11');
    expect(parseMonth('2026-13')).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
    expect(monthRange('2026-12')).toEqual({ gte: new Date('2026-12-01T00:00:00Z'), lt: new Date('2027-01-01T00:00:00Z') });
  });
});

describe('money out', () => {
  const form = (amount: string, note: string, date = '2026-12-10') => {
    const r = parseMoneyOutForm({ amount, note, date });
    if (!r.ok) throw new Error(r.error);
    return r.data;
  };
  const balance = async () => (await clubBalanceSql('club', db)).total;

  it('checks the form', () => {
    expect(parseMoneyOutForm({ amount: '2jt', note: 'x', date: '2026-12-10' })).toEqual({ ok: false, error: 'Enter the amount in rupiah, like 2000000.' });
    expect(parseMoneyOutForm({ amount: '0', note: 'x', date: '2026-12-10' }).ok).toBe(false);
    expect(parseMoneyOutForm({ amount: '999999999', note: 'x', date: '2026-12-10' })).toEqual({ ok: false, error: 'That amount looks too large.' });
    expect(parseMoneyOutForm({ amount: '2.000.000', note: '  ', date: '2026-12-10' }).ok).toBe(false);
    expect(parseMoneyOutForm({ amount: '2.000.000', note: 'x'.repeat(81), date: '2026-12-10' }).ok).toBe(false);
    expect(parseMoneyOutForm({ amount: '2.000.000', note: 'Kulkas', date: '10/12' })).toEqual({ ok: false, error: 'Pick the day it was spent.' });
    expect(parseMoneyOutForm({ amount: 'Rp 2.000.000', note: ' Cicil   Uang Rumah ', date: '2026-12-10' })).toEqual({
      ok: true,
      data: { amount: 2_000_000, note: 'Cicil Uang Rumah', date: '2026-12-10' },
    });
  });

  it('lowers the club balance by exactly its amount; edit, delete and Undo keep it exact', async () => {
    const start = await balance();
    const added = await addMoneyOut(db, actor, form('2000000', 'Cicil Uang Rumah'));
    expect(added.summary).toBe('Added Cicil Uang Rumah −Rp 2.000.000');
    expect(await balance()).toBe(start - 2_000_000);

    const edited = await editMoneyOut(db, actor, added.id, form('1500000', 'Cicil Uang Bengkel', '2026-12-09'));
    expect(edited.summary).toBe('Changed Cicil Uang Bengkel: “Cicil Uang Rumah” → “Cicil Uang Bengkel”, Rp 2.000.000 → Rp 1.500.000, Thu, 10 Dec → Wed, 9 Dec');
    expect(await balance()).toBe(start - 1_500_000);
    await undo(db, actor, edited.auditId);
    expect(await db.outflow.findUnique({ where: { id: added.id } })).toMatchObject({ amount: 2_000_000, note: 'Cicil Uang Rumah', at: new Date('2026-12-10') });
    expect(await balance()).toBe(start - 2_000_000);

    const removed = await deleteMoneyOut(db, actor, added.id);
    expect(removed.summary).toBe('Removed Cicil Uang Rumah −Rp 2.000.000');
    expect(await balance()).toBe(start);
    await undo(db, actor, removed.auditId);
    expect(await balance()).toBe(start - 2_000_000);

    await undo(db, actor, added.auditId);
    expect(await balance()).toBe(start);
    // One audit row per change, plus one per undo.
    expect((await db.auditLog.findMany({ orderBy: { at: 'asc' } })).map((r) => r.action)).toEqual([
      'moneyout.add',
      'moneyout.edit',
      'undo',
      'moneyout.delete',
      'undo',
      'undo',
    ]);
  });

  it('only for its own club; nothing changed is an error', async () => {
    const { id } = await addMoneyOut(db, actor, form('100000', 'Kulkas'));
    await expect(editMoneyOut(db, actor, id, form('100000', 'Kulkas'))).rejects.toThrow('Nothing changed.');
    await expect(deleteMoneyOut(db, stranger, id)).rejects.toThrow('That money out was already removed.');
    await expect(editMoneyOut(db, stranger, id, form('1', 'x'))).rejects.toThrow('That money out was already removed.');
  });

  it('grouped by month with totals; past notes as suggestions; History wording', async () => {
    await addMoneyOut(db, actor, form('2000000', 'Cicil Uang Rumah', '2026-10-24'));
    await addMoneyOut(db, actor, form('2000000', 'Cicil Uang Rumah', '2026-09-01'));
    await addMoneyOut(db, actor, form('2000000', 'Cicil Uang Bengkel', '2026-09-26'));
    const { id } = await addMoneyOut(db, actor, form('1000000', 'Kulkas', '2026-06-26'));
    const list = await moneyOutByMonth(db, 'club');
    expect(list.total).toBe(7_000_000);
    expect(list.count).toBe(4);
    expect(list.since).toBe('2026-06');
    expect(list.months.map((m) => [m.month, m.total, m.items.map((i) => i.date)])).toEqual([
      ['2026-10', 2_000_000, ['2026-10-24']],
      ['2026-09', 4_000_000, ['2026-09-26', '2026-09-01']],
      ['2026-06', 1_000_000, ['2026-06-26']],
    ]);
    expect(list.months.find((m) => m.month === '2026-06')!.items[0]).toEqual({ id, note: 'Kulkas', date: '2026-06-26', amount: 1_000_000 });
    expect(groupMoneyOut([])).toEqual({ total: 0, count: 0, since: null, months: [] });
    expect((await moneyOutSuggestions(db, 'club'))[0]).toBe('Cicil Uang Rumah');

    const ctx = { holderName: () => undefined, entryName: () => undefined };
    const rows = await db.auditLog.findMany({ orderBy: { at: 'asc' }, take: 1 });
    expect(describeRow({ ...rows[0]!, actorName: 'Dyah' } as never, ctx as never)).toContain('added money out: Cicil Uang Rumah −Rp 2.000.000');
  });
});
