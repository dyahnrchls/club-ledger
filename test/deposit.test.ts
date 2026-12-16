import { describe, expect, it } from 'vitest';
import { depositStatus, playersWithDeposit, weeksFor, weeksText } from '../src/lib/deposit.ts';

describe('simple deposits: N of W weeks, no balance', () => {
  // As in the design: Ronaldo pays 120k for 4 weeks on 28 Nov; 28 Nov (didn't come) and 5 Dec paid by deposit.
  const ronaldo = [{ amount: 120_000, weeks: 4, date: '2026-11-28' }];

  it('counts the weeks used from the sessions paid by deposit since it was paid', () => {
    const status = depositStatus(ronaldo, ['2026-11-14', '2026-11-28', '2026-12-05'], 30_000)!;
    expect(status).toMatchObject({ weeks: 4, used: 2, left: 2, guessed: false });
    expect(weeksText(status)).toBe('2 of 4 weeks used');
  });

  it('uses the latest deposit', () => {
    const status = depositStatus([...ronaldo, { amount: 60_000, weeks: null, date: '2026-12-12' }], ['2026-12-05', '2026-12-12'], 30_000)!;
    expect(status).toMatchObject({ last: { date: '2026-12-12' }, weeks: 2, used: 1, left: 1, guessed: true });
  });

  it('does not count the previous deposit’s final same-day session against the new deposit', () => {
    const deposits = [
      { amount: 60_000, weeks: null, date: '2026-11-14' },
      { amount: 120_000, weeks: null, date: '2026-11-28' },
    ];
    const status = depositStatus(deposits, ['2026-11-14', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19'], 30_000)!;
    expect(status).toMatchObject({ last: { date: '2026-11-28' }, weeks: 4, used: 3, left: 1, usedDates: ['2026-12-05', '2026-12-12', '2026-12-19'] });
  });

  it('works out the weeks from the price when not said', () => {
    expect(weeksFor({ amount: 120_000, weeks: null }, 30_000)).toBe(4);
    expect(weeksFor({ amount: 15_000, weeks: null }, 30_000)).toBe(1); // at least one
    expect(weeksFor({ amount: 50_000, weeks: 0 }, 0)).toBe(1);
    expect(weeksText({ used: 0, weeks: 1 })).toBe('0 of 1 week used');
  });

  it('no deposit, no section', () => {
    expect(depositStatus([], ['2026-12-05'], 30_000)).toBeNull();
  });

  it('players with weeks left go to "Paid by deposit" on import', () => {
    const deposits = new Map([
      ['ronaldo', ronaldo],
      ['done', [{ amount: 60_000, weeks: 2, date: '2026-11-21' }]],
    ]);
    const used = new Map([
      ['ronaldo', ['2026-11-28', '2026-12-05']],
      ['done', ['2026-11-21', '2026-11-28']],
    ]);
    expect([...playersWithDeposit(deposits, used, () => 30_000)]).toEqual(['ronaldo']);
  });
});
