import { describe, expect, it } from 'vitest';
import { describe as say, groupLabel, historyTime, initials, nameList, summary, targetLabel, type AuditRow } from '../src/lib/history.ts';
import { planRepaste, repasteSummary } from '../src/lib/repaste.ts';

const holders: Record<string, string> = { dy: 'Dyah · transfer', al: 'Alyssa · transfer' };
const ctx = { holderName: (id: string) => holders[id], entryName: (id: string) => ({ e1: 'Nabila', e2: 'Ammar' })[id] };
const row = (action: string, before: unknown = null, after: unknown = null): AuditRow => ({ id: 'x', action, before, after, at: '2026-12-05T02:40:00Z', actorName: 'Dyah' });

describe('history sentences', () => {
  it('a move from one group, as in the design', () => {
    const r = row('attendance.move', { entries: [{ id: 'e1', name: 'Nabila', holderId: null, paidByDeposit: false, noShow: false }] }, { ids: ['e1'], names: ['Nabila'], target: { kind: 'holder', holderId: 'dy' } });
    expect(say(r, ctx)).toBe('Dyah moved Nabila from Not sorted to Dyah · transfer');
  });

  it('old move rows (ids only, no before) still read well', () => {
    expect(say(row('attendance.move', null, { ids: ['e1', 'e2'], target: { kind: 'absent' } }), ctx)).toBe('Dyah moved Nabila and Ammar to Didn’t come');
    expect(say(row('attendance.move', null, { ids: ['gone'], target: { kind: 'deposit' }, auto: true }), ctx)).toBe(
      'Dyah moved a player to Paid by deposit (deposit, by itself)',
    );
  });

  it.each([
    ['session.import', null, { players: 23 }, 'Dyah imported 23 players from Reclub'],
    ['session.import', null, { players: 1 }, 'Dyah imported 1 player from Reclub'],
    ['session.import.legacy', null, null, 'Dyah brought this week in from the old notes'],
    ['session.close', null, null, 'Dyah closed the session'],
    ['session.reopen', null, null, 'Dyah reopened the session'],
    ['session.delete', null, null, 'Dyah deleted the session'],
    ['session.restore', null, null, 'Dyah restored the session'],
    ['attendance.add', null, { entries: [{ name: 'Rio' }], newPlayer: true }, 'Dyah added Rio as a new player'],
    ['attendance.remove', { entries: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] }, null, 'Dyah removed A, B and 2 others'],
    ['attendance.amount', { amount: 30_000 }, { name: 'Alyssa', amount: 20_000 }, 'Dyah changed Alyssa’s amount from Rp 30.000 to Rp 20.000'],
    ['player.rename', { name: 'fajar30' }, { name: 'Fajar' }, 'Dyah renamed fajar30 to Fajar'],
    ['session.repaste', { entries: [{ name: 'Old' }] }, { entries: [{ name: 'New' }, { name: 'Two' }] }, 'Dyah pasted the Reclub list again: added New and Two, removed Old'],
    ['session.repaste', { entries: [] }, { entries: [] }, 'Dyah pasted the Reclub list again, nothing changed'],
    ['expense.add', null, { category: 'GOR', amount: 110_000 }, 'Dyah added GOR −Rp 110.000'],
    ['expense.delete', { category: 'Photographer', amount: 50_000 }, null, 'Dyah removed Photographer −Rp 50.000'],
    ['other.add', null, { kind: 'DEPOSIT', who: 'Ronaldo', amount: 120_000 }, 'Dyah added a deposit from Ronaldo +Rp 120.000'],
    ['other.add', null, { kind: 'OTHER', note: 'Sponsor', amount: 50_000 }, 'Dyah added “Sponsor” +Rp 50.000'],
    ['other.delete', { kind: 'CHIP_IN', who: 'Alyssa', amount: 10_000 }, null, 'Dyah removed a chip in from Alyssa +Rp 10.000'],
    ['other.delete', { kind: 'OTHER', note: 'Fix', amount: -10_000 }, null, 'Dyah removed “Fix” −Rp 10.000'],
    ['chipin.add', null, { rows: [{ who: 'Alyssa', amount: 15_000 }, { who: 'Dyah', amount: 15_000 }] }, 'Dyah added a chip in: Alyssa Rp 15.000, Dyah Rp 15.000'],
    ['deposit.topup', null, { amount: 90_000 }, 'Dyah added a deposit Rp 90.000'],
    ['undo', null, { summary: 'Removed Rio' }, 'Dyah undid: Removed Rio'],
    ['something.new', null, null, 'Dyah something new'],
  ])('%s', (action, before, after, text) => {
    expect(say(row(action, before, after), ctx)).toBe(text);
  });

  it('summary drops the actor and starts with a capital', () => {
    expect(summary({ action: 'session.close', before: null, after: null }, ctx)).toBe('Closed the session');
  });
});

describe('helpers', () => {
  it('name lists', () => {
    expect([[], ['A'], ['A', 'B'], ['A', 'B', 'C']].map(nameList)).toEqual(['nobody', 'A', 'A and B', 'A, B and C']);
  });

  it('labels', () => {
    expect(targetLabel({ kind: 'paidNoShow' }, ctx.holderName)).toBe('Paid, didn’t come');
    expect(targetLabel({ kind: 'holder', holderId: 'nope' }, ctx.holderName)).toBe('an account');
    expect(targetLabel({ kind: 'teleport' }, ctx.holderName)).toBe('somewhere else');
    expect(groupLabel({ holderId: null, noShow: true }, ctx.holderName)).toBe('Didn’t come');
    expect(groupLabel({ holderId: 'al' }, ctx.holderName)).toBe('Alyssa · transfer');
  });

  it('time in Jakarta, with the day', () => {
    expect(historyTime('2026-12-05T02:42:00Z')).toBe('Sat, 5 Dec · 09:42');
    expect(historyTime('2026-12-05T18:30:00Z')).toBe('Sun, 6 Dec · 01:30'); // after midnight there
  });

  it('initials', () => {
    expect([initials('Dyah Nurcahyani'), initials('alyssa'), initials('  ')]).toEqual(['DN', 'AL', '?']);
  });
});

describe('planRepaste', () => {
  const players = [
    { id: 'p1', name: 'Mega', type: 'MEMBER' as const, priceOverride: null, aliases: ['Megs'] },
    { id: 'p2', name: 'Fadhli', type: 'RECLUB' as const, priceOverride: null, aliases: [] },
  ];
  const e = (id: string, playerId: string, patch = {}) => ({ id, playerId, holderId: null, paidByDeposit: false, noShow: false, ...patch });

  it('matches aliases, skips repeats and blanks', () => {
    const plan = planRepaste([], ['megs', 'Megs', ' ', 'New Face'], players);
    expect(plan).toEqual({ add: [{ playerId: 'p1', name: 'Mega' }, { playerId: null, name: 'New Face' }], remove: [], check: [] });
  });

  it('never guesses a lookalike, and keeps one already here under another spelling', () => {
    expect(planRepaste([], ['Fadli'], players).check).toEqual(['Fadli']);
    expect(planRepaste([e('a', 'p2')], ['Fadli'], players)).toEqual({ add: [], remove: [], check: [] });
  });

  it('drops only unsorted people', () => {
    const entries = [e('a', 'p1'), e('b', 'p2', { paidByDeposit: true })];
    expect(planRepaste(entries, [], players).remove).toEqual(['a']);
  });

  it('summary', () => {
    expect(repasteSummary(2, 1)).toBe('+2 added, 1 removed');
  });
});
