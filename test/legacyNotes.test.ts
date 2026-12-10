import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAmount, parseEntry, parseLegacyNotes, sectionOf } from '../src/parse/legacyNotes.ts';

const notes = readFileSync(new URL('./fixtures/legacy-notes.txt', import.meta.url), 'utf8');
const holders = ['andi', 'sinta'];
const sessions = parseLegacyNotes(notes, { holders });
const byDate = (d: string) => sessions.find((s) => s.date === d)!;
const names = (d: string, section: string) => byDate(d).entries.filter((e) => e.section === section).map((e) => e.name);

describe('parseLegacyNotes', () => {
  it('finds every session, oldest first, and stops at "Uang Keluar"', () => {
    expect(sessions.map((s) => s.date)).toEqual(['2026-04-18', '2026-07-11', '2026-11-28', '2026-12-05']);
  });

  it('splits a week by who received the money', () => {
    expect(names('2026-12-05', 'DEPOSIT')).toEqual(['rio']);
    expect(names('2026-12-05', 'andi')).toEqual(['hendra', 'bagas', 'wahyu', 'tia', 'lala', 'bimo']);
    expect(names('2026-12-05', 'sinta')).toEqual(['rangga', 'dina', 'putra', 'sari']);
  });

  it('keeps written amounts and leaves the rest as default price', () => {
    const andi = byDate('2026-12-05').entries.filter((e) => e.section === 'andi');
    expect(andi.find((e) => e.name === 'tia')!.amount).toBe(30_000);
    expect(andi.find((e) => e.name === 'hendra')!.amount).toBeNull();
  });

  it('"(gak dateng)" means paid but did not come', () => {
    const rio = byDate('2026-11-28').entries.find((e) => e.section === 'DEPOSIT')!;
    expect(rio).toMatchObject({ name: 'rio', amount: 30_000, noShow: true, note: 'gak dateng' });
  });

  it('recognises guests: "bimo+1" and "temen bimo"', () => {
    const guests = byDate('2026-11-28').entries.filter((e) => e.plusOneOf);
    expect(guests.map((g) => g.plusOneOf)).toEqual(['bimo', 'bimo']);
  });

  it('reads old weeks written without numbers', () => {
    expect(names('2026-04-18', 'andi')).toEqual(['fajar', 'bagas', 'yuda']);
    expect(names('2026-04-18', 'sinta')).toEqual(['rangga']);
  });

  it('a list with no heading is kept, owner marked unknown', () => {
    expect(names('2026-07-11', 'UNKNOWN')).toEqual(['kiki', 'lala']);
  });
});

describe('helpers', () => {
  it.each([
    ['20', 20_000], ['20k', 20_000], ['120rb', 120_000], ['35', 35_000], ['abc', null],
  ])('parseAmount(%s) → %s', (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });

  it.each([
    ['andi', 'andi'], ['Andi:', 'andi'], ['sinta - transfer', 'sinta'], ['andi cash', 'CASH'], ['cash', 'CASH'],
    ['sudah bayar by deposit', 'DEPOSIT'], ['total 90', null], ['someone else', null],
  ])('sectionOf(%s) → %s', (line, expected) => {
    expect(sectionOf(line, holders)).toBe(expected);
  });

  it('keeps extra words after the amount as a note', () => {
    expect(parseEntry('jonathan 30 deposit', 'andi')).toMatchObject({ name: 'jonathan', amount: 30_000, note: 'deposit' });
  });

  it('an amount glued to the name: "fajar30", "fajar 30" and "fajar 30k" are all fajar + 30000', () => {
    for (const raw of ['fajar30', 'fajar 30', 'fajar 30k', 'Fajar30k', 'fajar30rb']) {
      expect(parseEntry(raw, 'andi'), raw).toMatchObject({ name: 'fajar', amount: 30_000, plusOneOf: null });
    }
    expect(parseEntry('bang bismo25', 'andi')).toMatchObject({ name: 'bang bismo', amount: 25_000 });
    // One trailing digit is part of a name, and "+1" is still a guest.
    expect(parseEntry('rizky2', 'andi')).toMatchObject({ name: 'rizky2', amount: null });
    expect(parseEntry('sellyn+1', 'andi')).toMatchObject({ name: 'sellyn+1', amount: null, plusOneOf: 'sellyn' });
    expect(parseEntry('30', 'andi')).toMatchObject({ name: '30', amount: null });
  });

  it('a "<holder> <amount>" subtotal line ends the list', () => {
    const [week] = parseLegacyNotes('Basket, 1 Mei 2026\nandi\n1. tia\nandi 30\nnot a name', { holders });
    expect(week!.entries.map((e) => e.name)).toEqual(['tia']);
  });

  it('with no holders configured, every list is kept as unknown', () => {
    const [week] = parseLegacyNotes('Basket, 1 Mei 2026\n1. tia\n2. bagas', { holders: [] });
    expect(week!.entries.map((e) => e.section)).toEqual(['UNKNOWN', 'UNKNOWN']);
  });

  it('ignores empty lines', () => {
    expect(parseEntry('   ', 'andi')).toBeNull();
  });
});

describe('guests written with spaces', () => {
  it('reads "sellyn + 1" as a guest of sellyn, not a 1k payment', () => {
    expect(parseEntry('sellyn + 1', 'al')).toMatchObject({ name: 'sellyn + 1', plusOneOf: 'sellyn', amount: null });
    expect(parseEntry('aufa +2', 'al')).toMatchObject({ plusOneOf: 'aufa', amount: null });
    expect(parseEntry('aufa+1 20k', 'al')).toMatchObject({ plusOneOf: 'aufa', amount: 20_000 });
  });
});
