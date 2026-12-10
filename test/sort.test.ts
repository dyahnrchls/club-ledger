import { describe, expect, it } from 'vitest';
import {
  applyMove,
  autoDepositIds,
  canMarkPaidNoShow,
  groupEntries,
  isMoveTarget,
  toMoneySession,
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
});

describe('toMoneySession', () => {
  it('feeds the money rules: collected, deposit, expenses and unpaid', () => {
    const s = toMoneySession('s1', '2026-12-12', entries, [{ category: 'GOR', amount: 110_000, holderId: 'h-andi' }]);
    expect(s.deletedAt).toBeNull();
    const summary = summarizeSession(s);
    expect(summary).toMatchObject({ collected: 30_000, depositUsed: 30_000, expenses: 110_000, net: -80_000 });
    expect(summary.unpaid).toEqual(['p-1', 'p-2']);
  });
});

describe('parseExpenseForm', () => {
  it('accepts a named amount and who paid it', () => {
    expect(parseExpenseForm({ category: '  Photographer ', amount: '150k', holderId: 'h-cash' })).toEqual({
      ok: true,
      data: { category: 'Photographer', amount: 150_000, holderId: 'h-cash' },
    });
  });

  it.each([
    [{ amount: '10', holderId: 'h' }, /what it was for/],
    [{ category: 'x'.repeat(41), amount: '10', holderId: 'h' }, /40/],
    [{ category: 'GOR', amount: 'abc', holderId: 'h' }, /amount/],
    [{ category: 'GOR', amount: '0', holderId: 'h' }, /amount/],
    [{ category: 'GOR', amount: '999999999', holderId: 'h' }, /too large/],
    [{ category: 'GOR', amount: '110000' }, /who paid/],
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

describe('autoDepositIds', () => {
  it('moves only unsorted players whose deposit covers today', () => {
    const entries = [
      entry('1', 'Rio'), // 90k: enough
      entry('2', 'Sari'), // 20k: not enough for 30k, stays unsorted
      entry('3', 'Tia', { holderId: 'h-andi' }), // already paid someone
      entry('4', 'Budi', { noShow: true }), // didn't come
      entry('5', 'Nabila'), // no deposit
    ];
    const deposits = { 'p-1': 90_000, 'p-2': 20_000, 'p-3': 90_000, 'p-4': 90_000 };
    expect(autoDepositIds(entries, deposits)).toEqual(['1']);
  });

  it('an exact balance is enough', () => {
    expect(autoDepositIds([entry('1', 'Rio')], { 'p-1': 30_000 })).toEqual(['1']);
    expect(autoDepositIds([entry('1', 'Rio')], { 'p-1': 29_999 })).toEqual([]);
  });
});
