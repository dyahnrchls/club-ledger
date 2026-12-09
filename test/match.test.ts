import { describe, expect, it } from 'vitest';
import { levenshtein, matchName, normalize, type KnownPlayer } from '../src/match.ts';

const players: KnownPlayer[] = [
  { id: 'p1', name: 'joshua', aliases: [] },
  { id: 'p2', name: 'ammar', aliases: [] },
  { id: 'p3', name: 'fadhlisan', aliases: ['fadisan'] },
  { id: 'p4', name: 'fadli', aliases: [] },
  { id: 'p5', name: 'daniel', aliases: [] },
  { id: 'p6', name: 'eka', aliases: ['Mega'] },
];

describe('matchName', () => {
  it('an alias the organizers confirmed is an exact match', () => {
    expect(matchName('Fadisan', players)).toEqual({ kind: 'exact', playerId: 'p3' });
    expect(matchName('MEGA', players)).toEqual({ kind: 'exact', playerId: 'p6' });
  });

  it('suggests close spellings but never merges on its own', () => {
    const r = matchName('Yoshua', players);
    expect(r.kind).toBe('suggest');
  });

  it('"fadhli" vs "fadli" is only a suggestion: they may be two people', () => {
    expect(matchName('fadhli', players)).toEqual({
      kind: 'suggest', candidates: [{ playerId: 'p4', name: 'fadli', reason: '1 letter different' }],
    });
  });

  it('does not guess from very short names (Am is not Ammar)', () => {
    expect(matchName('Am', players)).toEqual({ kind: 'new' });
  });

  it('suggests a full name that starts with a known first name', () => {
    expect(matchName('Daniel Ozorio', players)).toMatchObject({
      kind: 'suggest', candidates: [{ playerId: 'p5', reason: 'same first name' }],
    });
  });

  it('a brand new name is new', () => {
    expect(matchName('Kiki', players)).toEqual({ kind: 'new' });
  });
});

describe('helpers', () => {
  it('normalize trims, lowercases and removes accents', () => {
    expect(normalize('  Andé   Putra ')).toBe('ande putra');
  });

  it.each([
    ['joshua', 'yoshua', 1], ['fadisan', 'fadhlisan', 2], ['abc', 'abc', 0], ['', 'abc', 3],
  ])('levenshtein(%s, %s) = %i', (a, b, d) => {
    expect(levenshtein(a, b)).toBe(d);
  });
});
