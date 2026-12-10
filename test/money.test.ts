import { describe, expect, it } from 'vitest';
import {
  clubBalance, defaultExpenses, depositBalance, depositBalances, DEPOSIT, priceFor, sessionsLeft, summarizeSession,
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

describe('depositBalances', () => {
  it('matches depositBalance for every player, skipping deleted sessions', () => {
    const topups: LedgerEvent[] = [
      { kind: 'DEPOSIT_TOPUP', playerId: 'rio', amount: 120_000, paidTo: 'HOLDER_A' },
      { kind: 'DEPOSIT_TOPUP', playerId: 'sari', amount: 30_000, paidTo: 'HOLDER_A' },
    ];
    const events: LedgerEvent[] = [
      ...topups,
      { kind: 'SESSION', session: dec5 },
      { kind: 'SESSION', session: { ...dec5, id: 'gone', deletedAt: 'x' } },
      { kind: 'TRANSFER', from: 'HOLDER_A', to: 'HOLDER_B', amount: 10_000 },
    ];
    const all = depositBalances(events);
    expect(all.rio).toBe(depositBalance('rio', events));
    expect(all.sari).toBe(30_000);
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

describe('deposits and the club’s money', () => {
  // Rio pays 120k for four weeks to Holder A, then plays from the deposit.
  const topup: LedgerEvent = { kind: 'DEPOSIT_TOPUP', playerId: 'rio', amount: 120_000, paidTo: 'HOLDER_A' };
  const week = (id: string, rio: AttendanceEntry['paidTo'], deletedAt: string | null = null): LedgerEvent => ({
    kind: 'SESSION',
    session: { id, date: id, deletedAt, entries: [entry('tia', 'HOLDER_A', 20_000), entry('rio', rio, 30_000)], expenses: [] },
  });

  it('a top-up raises the club balance once, when it is paid', () => {
    expect(clubBalance([topup]).byHolder).toEqual({ HOLDER_A: 120_000 });
    const fourWeeks = [topup, week('w1', DEPOSIT), week('w2', DEPOSIT), week('w3', DEPOSIT), week('w4', DEPOSIT)];
    // Only Tia's 4 × 20k is new money; Rio's weeks were counted in the 120k.
    expect(clubBalance(fourWeeks).total).toBe(120_000 + 4 * 20_000);
    expect(depositBalance('rio', fourWeeks)).toBe(0);
  });

  it('using the deposit doesn’t add money', () => {
    const paidFromDeposit = summarizeSession({ id: 's', date: 's', entries: [entry('rio', DEPOSIT, 30_000)], expenses: [] });
    expect(paidFromDeposit).toMatchObject({ collected: 0, depositUsed: 30_000, net: 0 });
    expect(clubBalance([topup, week('w1', DEPOSIT)])).toEqual(clubBalance([topup, week('w1', null)])); // same as not paid at all
    expect(clubBalance([topup, week('w1', DEPOSIT)]).total).toBe(clubBalance([topup, week('w1', 'HOLDER_A')]).total - 30_000);
  });

  it('a correction changes only the deposit balance', () => {
    const before: LedgerEvent[] = [topup, week('w1', DEPOSIT)];
    const after: LedgerEvent[] = [...before, { kind: 'DEPOSIT_CORRECTION', playerId: 'rio', amount: -60_000, note: 'Old notes were off' }];
    expect(clubBalance(after)).toEqual(clubBalance(before));
    expect(depositBalance('rio', before)).toBe(90_000);
    expect(depositBalance('rio', after)).toBe(30_000);
    expect(depositBalances(after)).toEqual({ rio: 30_000 });
    expect(() => clubBalance([{ kind: 'DEPOSIT_CORRECTION', playerId: 'rio', amount: 0.5, note: '' }])).toThrow(/whole rupiah/);
  });

  it('a deleted session gives the deposit back, and its fees leave the balance', () => {
    const live = [topup, week('w1', DEPOSIT), week('w2', DEPOSIT)];
    const deleted = [topup, week('w1', DEPOSIT), week('w2', DEPOSIT, '2026-12-10')];
    expect(depositBalance('rio', live)).toBe(60_000);
    expect(depositBalance('rio', deleted)).toBe(90_000);
    expect(depositBalances(deleted)).toEqual({ rio: 90_000 });
    expect(clubBalance(live).total - clubBalance(deleted).total).toBe(20_000); // only Tia's fee; the top-up stays
  });

  it('says how many sessions are left at the player’s price', () => {
    expect(sessionsLeft(90_000, 30_000)).toBe(3);
    expect(sessionsLeft(50_000, 20_000)).toBe(2);
    expect(sessionsLeft(-30_000, 30_000)).toBe(0);
    expect(sessionsLeft(30_000, 0)).toBe(0);
  });
});
