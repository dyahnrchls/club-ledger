import { describe, expect, it } from 'vitest';
import {
  clubBalance, defaultExpenses, depositBalance, DEPOSIT, priceFor, summarizeSession,
  type AttendanceEntry, type LedgerEvent, type Session,
} from '../src/money.ts';

const entry = (playerId: string, paidTo: AttendanceEntry['paidTo'], amount: number, noShow = false): AttendanceEntry =>
  ({ playerId, paidTo, amount, noShow });

/** Shaped like a real Saturday: holder A 480k, holder B 110k, one deposit, GOR 110k. */
const dec5: Session = {
  id: 's-dec5',
  date: '2026-12-05',
  entries: [
    ...Array.from({ length: 16 }, (_, i) => entry(`p${i}`, 'HOLDER_A', 30_000)),
    // 16 × 30k = 480k
    entry('ronald', 'HOLDER_B', 30_000),
    entry('m1', 'HOLDER_B', 20_000),
    entry('m2', 'HOLDER_B', 20_000),
    entry('m3', 'HOLDER_B', 20_000),
    entry('m4', 'HOLDER_B', 20_000),
    entry('rio', DEPOSIT, 30_000),
  ],
  expenses: defaultExpenses('HOLDER_B'),
};

describe('priceFor', () => {
  it.each([
    ['MEMBER', undefined, 20_000],
    ['RECLUB', undefined, 30_000],
    ['RECLUB', 35_000, 35_000],
    ['MEMBER', 0, 0],
  ] as const)('%s with override %s → %i', (type, priceOverride, expected) => {
    expect(priceFor({ id: 'p', name: 'x', type, priceOverride })).toBe(expected);
  });
});

describe('summarizeSession', () => {
  it('matches what the old notes calculated (590 in, GOR 110, net 480)', () => {
    const s = summarizeSession(dec5);
    expect(s.collectedByHolder).toEqual({ HOLDER_A: 480_000, HOLDER_B: 110_000 });
    expect(s.collected).toBe(590_000);
    expect(s.expenses).toBe(110_000);
    expect(s.net).toBe(480_000);
  });

  it('does not count deposit payments as new money', () => {
    expect(summarizeSession(dec5).depositUsed).toBe(30_000);
  });

  it('a paid no-show keeps the money but does not attend', () => {
    const s = summarizeSession({ ...dec5, entries: [entry('rio', 'HOLDER_A', 30_000, true)], expenses: [] });
    expect(s.collected).toBe(30_000);
    expect(s.attended).toEqual([]);
    expect(s.unpaid).toEqual([]);
  });

  it('someone who came but is not sorted yet is unpaid', () => {
    const s = summarizeSession({ ...dec5, entries: [entry('budi', null, 30_000)], expenses: [] });
    expect(s.unpaid).toEqual(['budi']);
    expect(s.attended).toEqual(['budi']);
    expect(s.collected).toBe(0);
  });

  it('a session can lose money', () => {
    const s = summarizeSession({ ...dec5, entries: [entry('a', 'HOLDER_A', 30_000)] });
    expect(s.net).toBe(-80_000);
  });

  it.each([1.5, -10_000, Number.NaN])('rejects invalid amount %s', (amount) => {
    expect(() => summarizeSession({ ...dec5, entries: [entry('a', 'HOLDER_A', amount)] })).toThrow(/Invalid amount/);
  });
});

describe('clubBalance', () => {
  const events: LedgerEvent[] = [
    { kind: 'DEPOSIT_TOPUP', playerId: 'rio', amount: 120_000, paidTo: 'HOLDER_A' },
    { kind: 'SESSION', session: dec5 },
  ];

  it('adds top-ups and session net, per holder', () => {
    const b = clubBalance(events);
    expect(b.total).toBe(120_000 + 480_000);
    expect(b.byHolder).toEqual({ HOLDER_A: 600_000, HOLDER_B: 0 });
  });

  it('a transfer between holders does not change the total', () => {
    const b = clubBalance([...events, { kind: 'TRANSFER', from: 'HOLDER_A', to: 'HOLDER_B', amount: 100_000 }]);
    expect(b.total).toBe(600_000);
    expect(b.byHolder).toEqual({ HOLDER_A: 500_000, HOLDER_B: 100_000 });
  });

  it('money going out lowers the total', () => {
    const b = clubBalance([...events, { kind: 'OUTFLOW', from: 'HOLDER_A', amount: 200_000, note: 'trip' }]);
    expect(b.total).toBe(400_000);
  });

  it('deleting a session removes exactly its net, restoring brings it back', () => {
    const before = clubBalance(events).total;
    const deleted = clubBalance([events[0]!, { kind: 'SESSION', session: { ...dec5, deletedAt: '2026-12-06' } }]).total;
    expect(before - deleted).toBe(summarizeSession(dec5).net);
    expect(clubBalance(events).total).toBe(before);
  });
});

describe('depositBalance', () => {
  const topup: LedgerEvent = { kind: 'DEPOSIT_TOPUP', playerId: 'rio', amount: 120_000, paidTo: 'HOLDER_A' };

  it('goes down by each session paid from it', () => {
    expect(depositBalance('rio', [topup, { kind: 'SESSION', session: dec5 }])).toBe(90_000);
  });

  it('a deleted session gives the deposit back', () => {
    expect(depositBalance('rio', [topup, { kind: 'SESSION', session: { ...dec5, deletedAt: 'x' } }])).toBe(120_000);
  });

  it('is still charged when they paid by deposit but did not come', () => {
    const noShow: Session = { ...dec5, entries: [entry('rio', DEPOSIT, 30_000, true)] };
    expect(depositBalance('rio', [topup, { kind: 'SESSION', session: noShow }])).toBe(90_000);
  });
});
