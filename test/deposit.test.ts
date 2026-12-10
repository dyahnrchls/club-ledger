import { describe, expect, it } from 'vitest';
import { correctionAmount, depositHistory, type DepositInput } from '../src/lib/deposit.ts';
import { DEPOSIT, depositBalance, type LedgerEvent } from '../src/money.ts';

const input: DepositInput = {
  topups: [
    { id: 't1', date: '2026-11-14', amount: 60_000, holderId: 'andi', imported: true },
    { id: 't2', date: '2026-11-28', amount: 120_000, holderId: 'andi', imported: false },
  ],
  uses: [
    { sessionId: 's1', date: '2026-11-14', amount: 30_000, noShow: false, imported: true },
    { sessionId: 's2', date: '2026-11-28', amount: 30_000, noShow: true, imported: false },
    { sessionId: 's3', date: '2026-12-05', amount: 30_000, noShow: false, imported: false },
  ],
  corrections: [{ id: 'c1', date: '2026-12-06T10:00:00.000Z', amount: -30_000, note: 'Checked with Rio', by: 'Andi' }],
};

describe('depositHistory', () => {
  const { balance, lines } = depositHistory(input);

  it('ends at the same balance as depositBalance()', () => {
    const events: LedgerEvent[] = [
      ...input.topups.map((t): LedgerEvent => ({ kind: 'DEPOSIT_TOPUP', playerId: 'rio', amount: t.amount, paidTo: t.holderId })),
      ...input.corrections.map((c): LedgerEvent => ({ kind: 'DEPOSIT_CORRECTION', playerId: 'rio', amount: c.amount, note: c.note })),
      ...input.uses.map((u): LedgerEvent => ({
        kind: 'SESSION',
        session: { id: u.sessionId, date: u.date, entries: [{ playerId: 'rio', paidTo: DEPOSIT, amount: u.amount, noShow: u.noShow }], expenses: [] },
      })),
    ];
    expect(balance).toBe(depositBalance('rio', events));
    expect(balance).toBe(60_000);
  });

  it('lists newest first with the balance after each line; a top-up comes before that day’s use', () => {
    expect(lines.map((l) => [l.id, l.amount, l.balance])).toEqual([
      ['c1', -30_000, 60_000],
      ['use-s3', -30_000, 90_000],
      ['use-s2', -30_000, 120_000],
      ['t2', 120_000, 150_000],
      ['use-s1', -30_000, 30_000],
      ['t1', 60_000, 60_000],
    ]);
  });

  it('keeps which lines were imported', () => {
    expect(lines.filter((l) => l.kind !== 'correction' && l.imported).map((l) => l.id)).toEqual(['use-s1', 't1']);
  });
});

describe('correctionAmount', () => {
  it('is the one signed line that makes the balance right', () => {
    expect(correctionAmount(90_000, 60_000)).toBe(-30_000);
    expect(correctionAmount(-30_000, 0)).toBe(30_000);
    expect(correctionAmount(60_000, 60_000)).toBeNull();
  });
});
