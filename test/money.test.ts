import { describe, expect, it } from 'vitest';
import {
  clubBalance, defaultExpenses, DEPOSIT, priceFor, summarizeSession,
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
    entry('rio', DEPOSIT, 0), // paid by a deposit counted earlier: no amount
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

  it('counts who was paid by deposit, adding no money', () => {
    expect(summarizeSession(dec5)).toMatchObject({ paidByDeposit: 1, collected: 590_000 });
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
    { kind: 'ADJUSTMENT', holder: 'HOLDER_A', amount: 120_000, note: 'Opening balance' },
    { kind: 'SESSION', session: dec5 },
  ];

  it('adds money not tied to a session and session net, per holder', () => {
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

describe('adjustments', () => {
  it('count in a session’s net and the club balance, either sign', () => {
    const withAdj: Session = {
      ...dec5,
      adjustments: [
        { amount: 100_000, note: 'Chip-in', paidTo: 'HOLDER_A' },
        { amount: -40_000, note: 'Difference to the notes', paidTo: 'HOLDER_B' },
      ],
    };
    const plain = summarizeSession(dec5);
    const s = summarizeSession(withAdj);
    expect(s.adjustments).toBe(60_000);
    expect(s.net).toBe(plain.net + 60_000);

    const before = clubBalance([{ kind: 'SESSION', session: dec5 }]);
    const after = clubBalance([
      { kind: 'SESSION', session: withAdj },
      { kind: 'ADJUSTMENT', holder: 'HOLDER_A', amount: 1_000_000, note: 'Opening balance' },
    ]);
    expect(after.total).toBe(before.total + 60_000 + 1_000_000);
    expect(after.byHolder.HOLDER_B).toBe((before.byHolder.HOLDER_B ?? 0) - 40_000);
  });

  it('must be whole rupiah', () => {
    expect(() => summarizeSession({ ...dec5, adjustments: [{ amount: 0.5, note: 'x', paidTo: 'HOLDER_A' }] })).toThrow(/whole rupiah/);
    expect(() => clubBalance([{ kind: 'ADJUSTMENT', holder: 'HOLDER_A', amount: 1.5, note: 'x' }])).toThrow(/whole rupiah/);
  });
});

describe('simple deposits: counted once, as other money, where paid', () => {
  // Rio pays 120k for four weeks to Holder A on w1, then is listed as "Paid by deposit".
  const week = (id: string, rio: AttendanceEntry['paidTo'], deposit = 0, deletedAt: string | null = null): LedgerEvent => ({
    kind: 'SESSION',
    session: {
      id,
      date: id,
      deletedAt,
      entries: [entry('tia', 'HOLDER_A', 20_000), entry('rio', rio, rio === DEPOSIT ? 0 : 30_000)],
      expenses: [],
      adjustments: deposit ? [{ kind: 'DEPOSIT', amount: deposit, note: 'Deposit', paidTo: 'HOLDER_A' }] : [],
    },
  });
  const fourWeeks = [week('w1', DEPOSIT, 120_000), week('w2', DEPOSIT), week('w3', DEPOSIT), week('w4', DEPOSIT)];

  it('the deposit counts once, in the session where it was paid', () => {
    const w1 = summarizeSession((fourWeeks[0] as { session: Session }).session);
    expect(w1).toMatchObject({ collected: 20_000, adjustments: 120_000, net: 140_000, paidByDeposit: 1 });
    expect(w1.otherByKind).toEqual({ DEPOSIT: 120_000, CHIP_IN: 0, OTHER: 0 });
    // Tia's 4 × 20k plus Rio's 120k once: the later weeks add nothing for Rio.
    expect(clubBalance(fourWeeks).total).toBe(120_000 + 4 * 20_000);
  });

  it('a deposit-paid row adds 0, the same as not being there', () => {
    const paid = summarizeSession({ id: 's', date: 's', entries: [entry('rio', DEPOSIT, 0)], expenses: [] });
    expect(paid).toMatchObject({ collected: 0, net: 0, paidByDeposit: 1 });
    // Even an old row that still carries an amount adds nothing.
    expect(summarizeSession({ id: 's', date: 's', entries: [entry('rio', DEPOSIT, 30_000)], expenses: [] }).collected).toBe(0);
    expect(clubBalance([week('w2', DEPOSIT)]).total).toBe(20_000);
  });

  it('deleting the session it was paid in takes the deposit out of the balance', () => {
    const deleted = [week('w1', DEPOSIT, 120_000, '2026-12-10'), ...fourWeeks.slice(1)];
    expect(clubBalance(fourWeeks).total - clubBalance(deleted).total).toBe(140_000);
  });
});
