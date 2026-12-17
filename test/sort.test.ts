import { describe, expect, it } from 'vitest';
import {
  applyMove,
  amountAfterMove,
  canMarkPaidNoShow,
  groupEntries,
  isMoveTarget,
  latestAttendanceUpdates,
  toMoneySession,
  type AttendanceHistoryRow,
  type SortEntry,
} from '../src/lib/sort.ts';
import { parseExpenseForm } from '../src/lib/expenseForm.ts';
import { summarizeSession } from '../src/money.ts';

const entry = (id: string, name: string, patch: Partial<SortEntry> = {}): SortEntry => ({
  id,
  playerId: `p-${id}`,
  name,
  type: 'RECLUB',
  amount: 30_000,
  holderId: null,
  paidByDeposit: false,
  noShow: false,
  ...patch,
});

const holders = [
  { id: 'h-andi', name: 'Andi · transfer' },
  { id: 'h-cash', name: 'Cash' },
];

const entries = [
  entry('1', 'rio'),
  entry('2', 'Bima', { type: 'MEMBER', amount: 20_000 }),
  entry('3', 'Sari', { holderId: 'h-andi' }),
  entry('4', 'Dina', { paidByDeposit: true }),
  entry('5', 'Tono', { noShow: true }),
];

describe('applyMove', () => {
  it('moves the selected players to an account and clears no-show', () => {
    const moved = applyMove(entries, ['1', '5'], { kind: 'holder', holderId: 'h-cash' });
    expect(moved.filter((e) => e.holderId === 'h-cash').map((e) => [e.name, e.noShow])).toEqual([
      ['rio', false],
      ['Tono', false],
    ]);
    expect(moved[1]).toBe(entries[1]); // untouched rows are the same objects
  });

  it('moves back to not sorted and to didn’t come', () => {
    expect(applyMove(entries, ['3', '4'], { kind: 'unsorted' }).slice(2, 4).map((e) => [e.holderId, e.paidByDeposit])).toEqual([
      [null, false],
      [null, false],
    ]);
    expect(applyMove(entries, ['3'], { kind: 'absent' })[2]).toMatchObject({ holderId: null, noShow: true });
  });

  it('marks only paid players as paid, no-show', () => {
    const moved = applyMove(entries, ['1', '3'], { kind: 'paidNoShow' });
    expect([moved[0]!.noShow, moved[2]!.noShow]).toEqual([false, true]);
  });
});

describe('canMarkPaidNoShow', () => {
  it('needs every selected player to have paid and still be marked as came', () => {
    expect(canMarkPaidNoShow(entries, ['3', '4'])).toBe(true);
    expect(canMarkPaidNoShow(entries, ['3', '1'])).toBe(false);
    expect(canMarkPaidNoShow(applyMove(entries, ['3'], { kind: 'paidNoShow' }), ['3'])).toBe(false);
    expect(canMarkPaidNoShow(entries, [])).toBe(false);
  });
});

describe('isMoveTarget', () => {
  it('accepts only known targets', () => {
    expect(isMoveTarget({ kind: 'holder', holderId: 'h-1' })).toBe(true);
    expect(isMoveTarget({ kind: 'unsorted' })).toBe(true);
    expect(isMoveTarget({ kind: 'absent' })).toBe(true);
    expect(isMoveTarget({ kind: 'paidNoShow' })).toBe(true);
    expect(isMoveTarget({ kind: 'holder', holderId: '' })).toBe(false);
    expect(isMoveTarget({ kind: 'holder' })).toBe(false);
    expect(isMoveTarget({ kind: 'cash' })).toBe(false);
    expect(isMoveTarget(null)).toBe(false);
    expect(isMoveTarget('holder')).toBe(false);
  });
});

describe('groupEntries', () => {
  it('splits players into groups, sorted by name, with totals per account', () => {
    const withNoShow = applyMove(applyMove(entries, ['1'], { kind: 'holder', holderId: 'h-andi' }), ['1'], { kind: 'paidNoShow' });
    const g = groupEntries(withNoShow, holders);
    expect(g.unsorted.map((e) => e.name)).toEqual(['Bima']);
    expect(g.absent.map((e) => e.name)).toEqual(['Tono']);
    expect(g.deposit.map((e) => e.name)).toEqual(['Dina']);
    expect(g.holders.map((h) => [h.holder.name, h.entries.map((e) => e.name), h.total, h.noShows])).toEqual([
      ['Andi · transfer', ['rio', 'Sari'], 60_000, 1],
      ['Cash', [], 0, 0],
    ]);
  });

  it('orders payment entries oldest update first, newest last', () => {
    const updated = [
      entry('older', 'Zoe', { holderId: 'h-andi', updatedAt: 1 }),
      entry('newer', 'Amy', { holderId: 'h-andi', updatedAt: 2 }),
    ];

    expect(groupEntries(updated, holders).holders[0]!.entries.map((e) => e.id)).toEqual(['older', 'newer']);
  });
});

describe('latestAttendanceUpdates', () => {
  const row = (id: string, action: string, at: string, before: unknown, after: unknown): AttendanceHistoryRow => ({
    id,
    action,
    at: new Date(at),
    before,
    after,
  });

  it('uses the latest payment history event, including undo', () => {
    const updates = latestAttendanceUpdates([
      row('move-a', 'attendance.move', '2026-12-01T10:00:00Z', null, { ids: ['a'], target: { kind: 'holder', holderId: 'h-andi' } }),
      row('move-b', 'attendance.move', '2026-12-02T10:00:00Z', null, { ids: ['b'], target: { kind: 'holder', holderId: 'h-andi' } }),
      row('undo-a', 'undo', '2026-12-03T10:00:00Z', null, { of: 'move-a' }),
      row('add-new', 'attendance.add', '2026-12-04T10:00:00Z', null, { entries: [{ id: 'new' }] }),
    ]);

    expect(updates.get('a')).toBe(new Date('2026-12-03T10:00:00Z').getTime());
    expect(updates.get('b')).toBe(new Date('2026-12-02T10:00:00Z').getTime());
    expect(updates.get('new')).toBe(new Date('2026-12-04T10:00:00Z').getTime());
  });
});

describe('toMoneySession', () => {
  it('feeds the money rules: collected, deposit, expenses and unpaid', () => {
    const s = toMoneySession('s1', '2026-12-12', entries, [{ category: 'GOR', amount: 110_000, holderId: 'h-andi' }]);
    expect(s.deletedAt).toBeNull();
    const summary = summarizeSession(s);
    expect(summary).toMatchObject({ collected: 30_000, paidByDeposit: 1, expenses: 110_000, net: -80_000 });
    expect(summary.unpaid).toEqual(['p-1', 'p-2']);
  });
});

describe('parseExpenseForm', () => {
  it('accepts a named amount: always from the club balance, no account', () => {
    expect(parseExpenseForm({ category: '  Photographer ', amount: '150k' })).toEqual({
      ok: true,
      data: { category: 'Photographer', amount: 150_000 },
    });
  });

  it.each([
    [{ amount: '10' }, /what it was for/],
    [{ category: 'x'.repeat(41), amount: '10' }, /40/],
    [{ category: 'GOR', amount: 'abc' }, /amount/],
    [{ category: 'GOR', amount: '0' }, /amount/],
    [{ category: 'GOR', amount: '999999999' }, /too large/],
  ])('rejects %j', (input, message) => {
    const result = parseExpenseForm(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });
});

describe('deposits', () => {
  it('moves players to "paid by deposit"', () => {
    const moved = applyMove(entries, ['1', '5'], { kind: 'deposit' });
    expect([moved[0], moved[4]].map((e) => [e!.paidByDeposit, e!.holderId, e!.noShow])).toEqual([
      [true, null, false],
      [true, null, false],
    ]);
    expect(isMoveTarget({ kind: 'deposit' })).toBe(true);
    expect(groupEntries(moved, holders).deposit.map((e) => e.name)).toEqual(['Dina', 'rio', 'Tono']);
  });
});

describe('amounts when moving in and out of "Paid by deposit"', () => {
  it('a deposit row has no amount; moving out charges their price today', () => {
    const [rio] = applyMove([entry('1', 'rio', { price: 30_000 })], ['1'], { kind: 'deposit' });
    expect(rio).toMatchObject({ paidByDeposit: true, amount: 0 });
    const [back] = applyMove([rio!], ['1'], { kind: 'holder', holderId: 'h-andi' });
    expect(back).toMatchObject({ paidByDeposit: false, holderId: 'h-andi', amount: 30_000 });
  });

  it('other moves keep the amount; paid no-show stays a deposit row', () => {
    expect(amountAfterMove({ amount: 20_000, paidByDeposit: false }, { kind: 'absent' })).toBe(20_000);
    expect(amountAfterMove({ amount: 0, paidByDeposit: true, price: 30_000 }, { kind: 'paidNoShow' })).toBe(0);
    expect(amountAfterMove({ amount: 0, paidByDeposit: true }, { kind: 'unsorted' })).toBe(0); // no price known: unchanged
  });
});
