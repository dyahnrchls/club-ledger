import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inferYear, parseParticipant, parseReclub } from '../src/parse/reclub.ts';

const paste = readFileSync(new URL('./fixtures/reclub-paste.txt', import.meta.url), 'utf8');
const importedAt = new Date('2026-12-13T02:00:00Z');

describe('parseReclub with a real copy-paste', () => {
  const s = parseReclub(paste, importedAt);

  it('reads date, time, venue and price', () => {
    expect(s.date).toBe('2026-12-12');
    expect(s.time).toBe('06:00');
    expect(s.venue).toBe('Gor Kebon Jeruk');
    expect(s.priceFromTitle).toBe(30_000);
  });

  it('keeps organizers apart, so they are not counted twice', () => {
    expect(s.organizers).toEqual(['Mega', 'dina']);
    expect(s.participants).toHaveLength(6);
  });

  it("understands a +1", () => {
    expect(s.participants[3]).toEqual({ name: 'Bima', plusOneOf: 'Rio' });
  });

  it('has no warnings when the count matches', () => {
    expect(s.warnings).toEqual([]);
  });
});

describe('parseReclub edge cases', () => {
  it('warns when Reclub count and names do not match', () => {
    const cut = paste.trimEnd().split('\n').slice(0, -2).join('\n');
    expect(parseReclub(cut, importedAt).warnings[0]).toMatch(/says 6 participants but 4/);
  });

  it('handles PM times', () => {
    expect(parseReclub('Game\nFri, Jan 2 @7:30 PM\nCourt\nParticipants (1)\n1. A', importedAt).time).toBe('19:30');
  });

  it('a January session imported in December belongs to next year', () => {
    expect(parseReclub('Game\nFri, Jan 2 @7:30 PM\nCourt\nParticipants (1)\n1. A', importedAt).date).toBe('2027-01-02');
  });

  it('throws a helpful error without a date line', () => {
    expect(() => parseReclub('just some names\n1. A')).toThrow(/session date/);
  });

  it('throws on empty paste', () => {
    expect(() => parseReclub('   \n ')).toThrow(/empty/);
  });

  it('warns when there is no participants list', () => {
    expect(parseReclub('Game\nSat, Dec 12 @6:00 AM\nCourt', importedAt).warnings).toContain(
      'No participants found. Did you copy the "Participants" list?',
    );
  });
});

describe('helpers', () => {
  it.each([
    ["Bima (Rio's +1)", { name: 'Bima', plusOneOf: 'Rio' }],
    ['Bima (Rio’s +1)', { name: 'Bima', plusOneOf: 'Rio' }],
    ['Hendra Wijaya', { name: 'Hendra Wijaya', plusOneOf: null }],
  ])('parseParticipant(%s)', (raw, expected) => {
    expect(parseParticipant(raw)).toEqual(expected);
  });

  it('inferYear picks the closest year', () => {
    expect(inferYear(11, 30, new Date('2027-01-03T00:00:00Z'))).toBe(2026);
  });
});
