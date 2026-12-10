import { describe, expect, it } from 'vitest';
import { DIFFERENCE_NOTE, planMoneySync, type MoneyConfig } from '../src/lib/legacyMoney.ts';

const weeks = [
  { date: '2026-11-07', net: 500_000, topups: 0 },
  { date: '2026-11-14', net: 460_000, topups: 30_000 },
  { date: '2026-11-21', net: 490_000, topups: 0 },
  { date: '2026-11-28', net: 460_000, topups: 120_000 },
  { date: '2026-12-05', net: 490_000, topups: 0 },
];

const config: MoneyConfig = {
  weeks: {
    '2026-11-07': { target: 500_000 },
    '2026-11-14': { target: 510_000 },
    '2026-11-21': { target: 490_000 },
    '2026-11-28': { target: 590_000, note: 'Dyah’s list paid the court' },
    '2026-12-05': { target: 480_000 },
    '2026-12-12': { target: 1 },
  },
  outflows: [{ date: '2026-11-21', amount: 2_000_000, note: 'Cicil 2 Uang Bengkel' }],
  anchor: { date: '2026-12-05', balance: 1_070_000 },
  checkpoints: [
    { date: '2026-11-07', balance: 1_000_000 },
    { date: '2026-11-21', balance: 0, note: 'after moving 2jt out' },
  ],
};

describe('planMoneySync', () => {
  const plan = planMoneySync(weeks, config);

  it('adds a correction only where the app and the notes differ', () => {
    expect(plan.corrections).toEqual([
      { date: '2026-11-14', amount: 20_000, note: DIFFERENCE_NOTE },
      { date: '2026-11-28', amount: 10_000, note: 'Dyah’s list paid the court' },
      { date: '2026-12-05', amount: -10_000, note: DIFFERENCE_NOTE },
    ]);
  });

  it('picks the opening balance that lands on the anchor, and checks the other figures', () => {
    // 1.070 = opening + (500 + 510 + 490 + 590 + 480) − 2.000
    expect(plan.opening).toBe(1_070_000 - 2_570_000 + 2_000_000);
    expect(plan.checkpoints).toEqual([
      { date: '2026-11-07', notes: 1_000_000, app: 1_000_000, note: undefined },
      { date: '2026-11-21', notes: 0, app: 0, note: 'after moving 2jt out' },
    ]);
  });

  it('reports dates it could not match either way', () => {
    expect(plan.missing).toEqual(['2026-12-12']);
    const partial = planMoneySync([...weeks, { date: '2026-12-19', net: 1, topups: 0 }], { ...config, checkpoints: undefined });
    expect(partial.untargeted).toEqual(['2026-12-19']);
    expect(partial.checkpoints).toEqual([]);
  });
});
