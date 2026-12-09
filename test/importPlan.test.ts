import { describe, expect, it } from 'vitest';
import { buildImport, importCounts, resolveImport, unanswered, type ClubPlayer } from '../src/lib/importPlan.ts';
import { parseParticipant } from '../src/parse/reclub.ts';
import { formatDay, formatK } from '../src/lib/format.ts';

const players: ClubPlayer[] = [
  { id: 'p-mega', name: 'Mega', type: 'MEMBER', priceOverride: null, aliases: [] },
  { id: 'p-dina', name: 'Dina', type: 'RECLUB', priceOverride: null, aliases: ['dinaa'] },
  { id: 'p-hendra', name: 'Hendra', type: 'MEMBER', priceOverride: null, aliases: [] },
  { id: 'p-sarah', name: 'Sarah', type: 'RECLUB', priceOverride: null, aliases: [] },
];

const list = (...names: string[]) => names.map(parseParticipant);

describe('buildImport', () => {
  it('matches known players and asks about lookalikes; a +1 is a player of their own', () => {
    const { rows, duplicates } = buildImport(
      list('Mega', 'DINAA', 'Rio', "Kevin (Rio's +1)", 'Hendra Wijaya', 'Sara', "Tono (Zed's +1)"),
      players,
    );
    expect(duplicates).toEqual([]);
    expect(rows.map((r) => [r.name, r.resolution.kind])).toEqual([
      ['Mega', 'existing'],
      ['DINAA', 'existing'],
      ['Rio', 'new'],
      ['Kevin', 'new'],
      ['Hendra Wijaya', 'choose'],
      ['Sara', 'choose'],
      ['Tono', 'new'],
    ]);
  });

  it('keeps the first of names listed twice and skips blanks', () => {
    const { rows, duplicates } = buildImport(list('Rio', ' rio ', '   '), players);
    expect(rows.map((r) => r.name)).toEqual(['Rio']);
    expect(duplicates).toEqual(['rio']);
  });

});

describe('resolveImport', () => {
  const { rows } = buildImport(list('Mega', 'Rio', "Kevin (Rio's +1)", 'Sara'), players);

  it('waits for every lookalike to be answered', () => {
    expect(unanswered(rows, {}).map((r) => r.name)).toEqual(['Sara']);
    expect(resolveImport(rows, {})).toEqual({ ok: false, error: 'Check “Sara” first.' });
  });

  it('links lookalikes and creates new players', () => {
    const result = resolveImport(rows, { 1: { type: 'MEMBER' }, 3: { link: 'p-sarah' } });
    expect(result).toEqual({
      ok: true,
      rows: [
        { index: 0, name: 'Mega', playerId: 'p-mega', newType: null, addAlias: false },
        { index: 1, name: 'Rio', playerId: null, newType: 'MEMBER', addAlias: false },
        { index: 2, name: 'Kevin', playerId: null, newType: 'RECLUB', addAlias: false },
        { index: 3, name: 'Sara', playerId: 'p-sarah', newType: null, addAlias: true },
      ],
    });
  });

  it('lets a lookalike be someone new', () => {
    const result = resolveImport(rows, { 3: { link: null, type: 'MEMBER' } });
    if (!result.ok) throw new Error(result.error);
    expect(result.rows[3]).toMatchObject({ playerId: null, newType: 'MEMBER', addAlias: false });
  });

  it('rejects a link to a player that was not suggested', () => {
    expect(resolveImport(rows, { 3: { link: 'p-mega' } })).toMatchObject({ ok: false, error: expect.stringMatching(/changed/) });
  });

  it('rejects two names linked to the same player', () => {
    const twins = buildImport(list('Sara', 'Sarahh'), players).rows;
    expect(resolveImport(twins, { 0: { link: 'p-sarah' }, 1: { link: 'p-sarah' } })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/same player/),
    });
  });
});

describe('importCounts', () => {
  it('counts types from the club, answers and defaults', () => {
    const { rows } = buildImport(list('Mega', 'Dina', 'Rio', 'Joko', 'Sara'), players);
    expect(importCounts(rows, {}, players)).toEqual({ MEMBER: 1, RECLUB: 4, newFaces: 2 });
    expect(importCounts(rows, { 2: { type: 'MEMBER' }, 4: { link: 'p-sarah' } }, players)).toEqual({
      MEMBER: 2,
      RECLUB: 3,
      newFaces: 2,
    });
    expect(importCounts(rows, { 4: { link: null } }, players).newFaces).toBe(3);
    expect(importCounts(rows, { 4: { link: 'p-unknown' } }, players).RECLUB).toBe(4);
  });
});

describe('formatK / formatDay', () => {
  it('shortens prices', () => {
    expect([formatK(20_000), formatK(27_500), formatK(110_000), formatK(500)]).toEqual(['20k', '27.5k', '110k', 'Rp 500']);
  });
  it('formats calendar days without timezone drift', () => {
    expect(formatDay('2026-12-12')).toBe('Sat, 12 Dec');
    expect(formatDay('2027-01-01T00:00:00.000Z')).toBe('Fri, 1 Jan');
  });
});
