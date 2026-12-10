import { describe, expect, it } from 'vitest';
import { chipInRows, coveredInMonth, shortOfTarget, splitEvenly } from '../src/lib/target.ts';

describe('weekly target', () => {
  it('short = target − net, never below 0', () => {
    expect(shortOfTarget(470_000, 500_000)).toBe(30_000);
    expect(shortOfTarget(-20_000, 500_000)).toBe(520_000);
    expect(shortOfTarget(500_000, 500_000)).toBe(0);
    expect(shortOfTarget(650_000, 500_000)).toBe(0);
    expect(shortOfTarget(100, 0)).toBe(0); // no target set
  });

  it('split handles odd amounts: whole rupiah, adds up exactly', () => {
    expect(splitEvenly(30_000, 2)).toEqual([15_000, 15_000]);
    expect(splitEvenly(30_001, 2)).toEqual([15_001, 15_000]);
    expect(splitEvenly(100_000, 3)).toEqual([33_334, 33_333, 33_333]);
    expect(splitEvenly(1, 3)).toEqual([1, 0, 0]);
    for (const [total, parts] of [[30_001, 2], [99_999, 4], [7, 3]] as const) {
      expect(splitEvenly(total, parts).reduce((a, b) => a + b, 0)).toBe(total);
    }
    expect(splitEvenly(10, 0)).toEqual([]);
    expect(splitEvenly(0, 2)).toEqual([]);
  });

  const organizers = ['al', 'dy'];

  it('one organizer covers the whole gap', () => {
    expect(chipInRows({ kind: 'one', holderId: 'dy' }, 30_000, organizers)).toEqual([{ holderId: 'dy', amount: 30_000 }]);
    expect(chipInRows({ kind: 'one', holderId: 'cash' }, 30_000, organizers)).toEqual([]); // not an organizer
    expect(chipInRows({ kind: 'one', holderId: 'dy' }, 0, organizers)).toEqual([]);
  });

  it('split gives each organizer a share', () => {
    expect(chipInRows({ kind: 'split' }, 30_001, organizers)).toEqual([
      { holderId: 'al', amount: 15_001 },
      { holderId: 'dy', amount: 15_000 },
    ]);
  });

  it('custom amounts are saved per organizer, need not add up to the gap, skip 0', () => {
    expect(chipInRows({ kind: 'custom', amounts: { al: 10_000, dy: 20_000 } }, 30_000, organizers)).toEqual([
      { holderId: 'al', amount: 10_000 },
      { holderId: 'dy', amount: 20_000 },
    ]);
    expect(chipInRows({ kind: 'custom', amounts: { al: 50_000, dy: 0, cash: 5 } }, 30_000, organizers)).toEqual([{ holderId: 'al', amount: 50_000 }]);
    expect(chipInRows({ kind: 'custom', amounts: { al: 1.5 } }, 30_000, organizers)).toEqual([]);
  });

  it('covered by organizers this month', () => {
    const rows = [
      { date: '2026-12-05', kind: 'CHIP_IN', amount: 10_000 },
      { date: '2026-12-12', kind: 'CHIP_IN', amount: 30_000 },
      { date: '2026-12-12', kind: 'DEPOSIT', amount: 120_000 },
      { date: '2026-11-28', kind: 'CHIP_IN', amount: 50_000 },
    ];
    expect(coveredInMonth(rows, '2026-12')).toBe(40_000);
  });
});
