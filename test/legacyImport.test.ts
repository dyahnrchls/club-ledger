import { describe, expect, it } from 'vitest';
import { parseLegacyNotes } from '../src/parse/legacyNotes.ts';
import { planLegacyImport, playerName, type LegacyConfig } from '../src/lib/legacyImport.ts';

const notes = `
Basket, 5 Desember 2026

sudah bayar by deposit

   1. Rio 30k

andi

   1. hendra
   2. tia 20
   3. rio 120k
   4. bimo+1
   5. sinta

total 200

sinta

   1. tia
   2. rangga 20k
   3. hendra

Basket, 12 Desember 2026

sudah bayar by deposit

   1. Rio 30k

Basket, 1 Agustus 2026

INTERNAL ALUMNI 65

Basket, 28 November 2026

   1. rio utang (paid later)

andi

   1. hendra
   2. rio 60k
   3. rio

total 90

   1. kiki
   2. lala

total 60

cash

   1. wahyu (gak dateng)
`;

const config: LegacyConfig = {
  holders: { andi: 'Andi · transfer', sinta: 'Sinta · transfer', CASH: 'Cash' },
  unknownDefault: 'sinta',
  sectionByName: { '2026-11-28': { lala: 'unpaid' } },
  aliases: { sinta: 'Sinta Putri' },
  prices: { MEMBER: 20_000, RECLUB: 30_000 },
  courtCost: 110_000,
  courtHolder: 'Sinta · transfer',
  skipAfter: '2026-12-10',
};

const plan = planLegacyImport(parseLegacyNotes(notes, { holders: ['andi', 'sinta'] }), config);
const session = (date: string) => plan.sessions.find((s) => s.date === date)!;

describe('playerName', () => {
  it('title-cases names, applies aliases and names guests after their host', () => {
    expect(playerName({ name: 'jason chriselino', plusOneOf: null })).toBe('Jason Chriselino');
    expect(playerName({ name: 'figo oktavian/rayhan', plusOneOf: null })).toBe('Figo Oktavian/Rayhan');
    expect(playerName({ name: 'al', plusOneOf: null }, { al: 'Alyssa' })).toBe('Alyssa');
    expect(playerName({ name: 'ammar+1', plusOneOf: 'ammar' })).toBe('Ammar +1');
    expect(playerName({ name: 'aufa +2', plusOneOf: 'aufa' })).toBe('Aufa +2');
    expect(playerName({ name: 'temen bimo', plusOneOf: 'bimo' })).toBe('Bimo +1');
    expect(playerName({ name: 'rio utang', plusOneOf: null })).toBe('Rio');
  });
});

describe('planLegacyImport', () => {
  it('skips weeks written ahead of time and weeks with no players', () => {
    expect(plan.skipped).toEqual([
      { date: '2026-08-01', reason: 'no players listed' },
      { date: '2026-12-12', reason: 'written ahead of time' },
    ]);
    expect(plan.sessions.map((s) => s.date)).toEqual(['2026-11-28', '2026-12-05']);
  });

  it('works out member and Reclub from what people paid', () => {
    const types = Object.fromEntries(plan.players.map((p) => [p.name, p.type]));
    expect(types).toMatchObject({ Tia: 'MEMBER', Rangga: 'MEMBER', Hendra: 'RECLUB', Rio: 'RECLUB', 'Bimo +1': 'RECLUB' });
  });

  it('sorts payments by account, deposit, and splits a big payment into fee + top-up', () => {
    const dec5 = session('2026-12-05');
    expect(dec5.entries).toEqual([
      { player: 'Rio', amount: 30_000, holder: null, deposit: true, noShow: false },
      { player: 'Hendra', amount: 30_000, holder: 'Andi · transfer', deposit: false, noShow: false },
      { player: 'Tia', amount: 20_000, holder: 'Andi · transfer', deposit: false, noShow: false },
      { player: 'Bimo +1', amount: 30_000, holder: 'Andi · transfer', deposit: false, noShow: false },
      { player: 'Sinta Putri', amount: 30_000, holder: 'Andi · transfer', deposit: false, noShow: false },
      { player: 'Tia (2)', amount: 20_000, holder: 'Sinta · transfer', deposit: false, noShow: false },
      { player: 'Rangga', amount: 20_000, holder: 'Sinta · transfer', deposit: false, noShow: false },
      { player: 'Hendra (2)', amount: 30_000, holder: 'Sinta · transfer', deposit: false, noShow: false },
    ]);
    // Rio already paid by deposit today, and is listed twice: the 120k is all deposit.
    expect(dec5.topups).toEqual([{ player: 'Rio', holder: 'Andi · transfer', amount: 120_000 }]);
    expect(dec5.expenses).toEqual([{ category: 'GOR', amount: 110_000, holder: 'Sinta · transfer' }]);
    expect(dec5.notes).toContain('"tia" listed again: saved as Tia (2)');
  });

  it('handles "utang", unheaded lists, per-name overrides and no-shows', () => {
    const nov28 = session('2026-11-28');
    const by = Object.fromEntries(nov28.entries.map((e) => [e.player, e]));
    expect(by.Rio).toMatchObject({ deposit: true, amount: 30_000 });
    expect(nov28.topups).toEqual([
      { player: 'Rio', holder: 'Andi · transfer', amount: 60_000 },
      { player: 'Rio', holder: 'Andi · transfer', amount: 30_000 },
    ]);
    expect(by['Rio (2)']).toBeUndefined();
    expect(by.Kiki).toMatchObject({ holder: 'Sinta · transfer' });
    expect(by.Lala).toMatchObject({ holder: null, deposit: false });
    expect(by.Wahyu).toMatchObject({ holder: 'Cash', noShow: true });
    expect(nov28.notes.join('\n')).toMatch(/utang/);
    expect(nov28.notes.join('\n')).toMatch(/without a heading counted as Sinta · transfer/);
  });

  it('splits a single big payment into today’s fee and a top-up', () => {
    const one = planLegacyImport(
      parseLegacyNotes('Basket, 7 November 2026\nsudah bayar by deposit\n1. rio\nandi\n1. hendra\nBasket, 14 November 2026\nandi\n1. rio 90k', { holders: ['andi'] }),
      { ...config, courtCost: 0, unknownByDate: { '2026-11-07': 'unpaid' } },
    );
    const nov14 = one.sessions.find((s) => s.date === '2026-11-14')!;
    expect(nov14.entries).toEqual([{ player: 'Rio', amount: 30_000, holder: 'Andi · transfer', deposit: false, noShow: false }]);
    expect(nov14.topups).toEqual([{ player: 'Rio', holder: 'Andi · transfer', amount: 60_000 }]);
    expect(nov14.expenses).toEqual([]);
  });

  it('refuses a list it has no account for', () => {
    expect(() => planLegacyImport(parseLegacyNotes(notes, { holders: ['andi', 'sinta'] }), { ...config, holders: { andi: 'A' } })).toThrow(
      /no account set/,
    );
  });
});
