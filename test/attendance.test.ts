import { describe, expect, it } from 'vitest';
import { goneQuiet, monthlyAttendance, playerStats, usualHolder } from '../src/attendance.ts';
import type { Session } from '../src/money.ts';

const session = (date: string, players: string[], opts: { noShow?: string[]; deleted?: boolean } = {}): Session => ({
  id: date,
  date,
  entries: players.map((p) => ({ playerId: p, paidTo: 'HOLDER_A', amount: 30_000, noShow: opts.noShow?.includes(p) ?? false })),
  expenses: [],
  deletedAt: opts.deleted ? '2026-12-01' : null,
});

const sessions = [
  session('2026-10-03', ['tia', 'bagas']),
  session('2026-10-10', ['tia']),
  session('2026-10-17', ['bagas']),
  session('2026-10-24', ['tia', 'bagas']),
  session('2026-10-31', ['tia', 'bagas'], { noShow: ['bagas'] }),
  session('2026-11-07', ['tia']),
];

describe('playerStats', () => {
  it('counts sessions, first and last seen', () => {
    expect(playerStats('tia', sessions)).toEqual({
      sessions: 5, sessionsHeld: 6, firstSeen: '2026-10-03', lastSeen: '2026-11-07', streak: 3,
    });
  });

  it('a paid no-show does not count as attending', () => {
    const s = playerStats('bagas', sessions);
    expect(s.sessions).toBe(3);
    expect(s.lastSeen).toBe('2026-10-24');
    expect(s.streak).toBe(0);
  });

  it('ignores deleted sessions', () => {
    const withDeleted = [...sessions, session('2026-11-14', ['bagas'], { deleted: true })];
    expect(playerStats('bagas', withDeleted).sessions).toBe(3);
    expect(playerStats('tia', withDeleted).sessionsHeld).toBe(6);
  });

  it('works for someone who never came', () => {
    expect(playerStats('nobody', sessions)).toMatchObject({ sessions: 0, firstSeen: null, lastSeen: null, streak: 0 });
  });
});

describe('goneQuiet', () => {
  it('finds regulars who stopped coming', () => {
    expect(goneQuiet(['tia', 'bagas'], sessions, '2026-12-30', { minSessions: 3, days: 60 })).toEqual(['bagas']);
  });

  it('ignores people with too few sessions', () => {
    expect(goneQuiet(['bagas'], sessions, '2026-12-30', { minSessions: 5, days: 60 })).toEqual([]);
  });
});

describe('monthlyAttendance', () => {
  it('counts sessions held and attended per month, skipping deleted ones', () => {
    const all = [...sessions, session('2026-11-14', ['tia'], { deleted: true })];
    expect(monthlyAttendance('bagas', all)).toEqual([
      { month: '2026-10', came: 3, held: 5 },
      { month: '2026-11', came: 0, held: 1 },
    ]);
  });
});

describe('usualHolder', () => {
  it('picks the account paid most often, ignoring deposits and unpaid', () => {
    const mixed: Session[] = [
      session('2026-10-03', ['tia']),
      { ...session('2026-10-10', []), entries: [{ playerId: 'tia', paidTo: 'CASH', amount: 30_000, noShow: false }] },
      { ...session('2026-10-17', []), entries: [{ playerId: 'tia', paidTo: 'CASH', amount: 30_000, noShow: false }] },
      { ...session('2026-10-24', []), entries: [{ playerId: 'tia', paidTo: 'DEPOSIT', amount: 30_000, noShow: false }] },
      { ...session('2026-10-31', []), entries: [{ playerId: 'tia', paidTo: null, amount: 30_000, noShow: false }] },
    ];
    expect(usualHolder('tia', mixed)).toBe('CASH');
    expect(usualHolder('nobody', mixed)).toBeNull();
  });
});
