import { describe, expect, it } from 'vitest';
import { parseLegacyNotes } from '../src/parse/legacyNotes.ts';
import {
  pendingLines, planLedger, planLegacyImport, playerName, type LegacyConfig, type PaymentChoice,
} from '../src/lib/legacyImport.ts';
import { clubBalance, summarizeSession, type LedgerEvent } from '../src/money.ts';

/** Deposits counted as other money in the planned sessions. */
const depositIn = (events: LedgerEvent[]) =>
  events.reduce((sum, e) => sum + (e.kind === 'SESSION' ? summarizeSession(e.session).otherByKind.DEPOSIT : 0), 0);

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
  paymentChoices: { '2026-12-05': { 'rio 120k': 'topup' }, '2026-11-28': { 'rio 60k': 'topup' } },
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
      { player: 'Rio', amount: 0, holder: null, deposit: true, noShow: false }, // paid by deposit: no amount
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
    expect(by.Rio).toMatchObject({ deposit: true, amount: 0 });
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

  it('refuses a list it has no account for', () => {
    expect(() => planLegacyImport(parseLegacyNotes(notes, { holders: ['andi', 'sinta'] }), { ...config, holders: { andi: 'A' } })).toThrow(
      /no account set/,
    );
  });
});

describe('big amounts and deposit notes', () => {
  // Rio (Reclub, 30k) pays 120k: 4× the price. Tia writes "buat deposit" next to an ordinary 30k.
  const week = 'Basket, 7 November 2026\nandi\n1. hendra\n2. rio 120k\n3. tia 30 (buat deposit)\n4. bagas 45k';
  const base: LegacyConfig = { ...config, courtCost: 0, paymentChoices: undefined };
  const planWith = (choices: Record<string, PaymentChoice> = {}) =>
    planLegacyImport(parseLegacyNotes(week, { holders: ['andi'] }), { ...base, paymentChoices: { '2026-11-07': choices } });
  const andi = 'Andi · transfer';

  it('flags 2× the price or more and deposit notes, and leaves them out until answered', () => {
    const plan = planWith();
    expect(plan.flagged).toEqual([
      { date: '2026-11-07', line: 'rio 120k', player: 'Rio', amount: 120_000, price: 30_000, reason: 'amount', choice: null, suggested: null },
      { date: '2026-11-07', line: 'tia 30 (buat deposit)', player: 'Tia', amount: 30_000, price: 30_000, reason: 'note', choice: null, suggested: 'topup+today' },
    ]);
    expect(pendingLines(plan)).toHaveLength(2);
    // Bagas's 45k is under 2× and not a deposit user: an ordinary payment, as before.
    expect(plan.sessions[0]!.entries.map((e) => [e.player, e.amount])).toEqual([['Hendra', 30_000], ['Bagas', 45_000]]);
    expect(plan.sessions[0]!.topups).toEqual([]);
  });

  it('top-up: the whole amount goes into the deposit and Rio isn’t counted as playing', () => {
    const plan = planWith({ 'rio 120k': 'topup' });
    const s = plan.sessions[0]!;
    expect(s.entries.find((e) => e.player === 'Rio')).toBeUndefined();
    expect(s.topups).toEqual([{ player: 'Rio', holder: andi, amount: 120_000 }]);
    const events = planLedger(plan);
    expect(depositIn(events)).toBe(120_000); // counted once, as other money of this session
    expect(clubBalance(events).byHolder[andi]).toBe(30_000 + 45_000 + 120_000);
    expect(pendingLines(plan).map((f) => f.player)).toEqual(['Tia']);
  });

  it('top-up + today’s payment: 30k for today, 90k into the deposit', () => {
    const plan = planWith({ 'rio 120k': 'topup+today' });
    const s = plan.sessions[0]!;
    expect(s.entries.find((e) => e.player === 'Rio')).toEqual({ player: 'Rio', amount: 30_000, holder: andi, deposit: false, noShow: false });
    expect(s.topups).toEqual([{ player: 'Rio', holder: andi, amount: 90_000 }]);
    const events = planLedger(plan);
    expect(depositIn(events)).toBe(90_000);
    expect(clubBalance(events).byHolder[andi]).toBe(30_000 + 45_000 + 120_000);
  });

  it('normal payment: 120k for today, no deposit', () => {
    const plan = planWith({ 'rio 120k': 'payment', 'tia 30 (buat deposit)': 'payment' });
    const s = plan.sessions[0]!;
    expect(s.entries.find((e) => e.player === 'Rio')).toEqual({ player: 'Rio', amount: 120_000, holder: andi, deposit: false, noShow: false });
    expect(s.entries.find((e) => e.player === 'Tia')).toMatchObject({ amount: 30_000, holder: andi });
    expect(s.topups).toEqual([]);
    expect(depositIn(planLedger(plan))).toBe(0);
    expect(pendingLines(plan)).toEqual([]);
  });

  it('a normal payment stays one even after Rio paid from his deposit today', () => {
    const plan = planLegacyImport(
      parseLegacyNotes('Basket, 7 November 2026\nsudah bayar by deposit\n1. rio\nandi\n1. rio 60k', { holders: ['andi'] }),
      { ...base, paymentChoices: { '2026-11-07': { 'rio 60k': 'payment' } } },
    );
    expect(plan.flagged[0]!.suggested).toBe('topup');
    expect(plan.sessions[0]!.topups).toEqual([]);
    expect(plan.sessions[0]!.entries.map((e) => [e.player, e.amount, e.deposit])).toEqual([['Rio', 0, true], ['Rio (2)', 60_000, false]]);
  });

  it('refuses answers that can’t be right, and reports ones that match nothing', () => {
    expect(() => planWith({ 'rio 120k': 'deposit' as PaymentChoice })).toThrow(/use topup, topup\+today, payment/);
    expect(() => planWith({ 'tia 30 (buat deposit)': 'topup+today' })).toThrow(/not more than today’s 30k/);
    expect(planWith({ 'rio 12k': 'topup' }).unusedChoices).toEqual([{ date: '2026-11-07', line: 'rio 12k' }]);
  });
});

describe('organizers pay their own price; anything above is a chip in', () => {
  // As on 5 Dec: "al 30" in Alyssa's list. Alyssa is a member (20k).
  const week = 'Basket, 5 Desember 2026\nandi\n1. andi 30\n2. hendra\n3. tia 20\nsinta\n1. sinta 20';
  const base: LegacyConfig = { ...config, courtCost: 0, aliases: { andi: 'Andi', sinta: 'Sinta' }, paymentChoices: undefined };
  const members = 'Basket, 28 November 2026\nandi\n1. andi 20\n';
  const plan = planLegacyImport(parseLegacyNotes(`${week}\n${members}`, { holders: ['andi', 'sinta'] }), base);
  const s = plan.sessions.find((x) => x.date === '2026-12-05')!;

  it('“andi 30” → Andi 20k + 10k chip in, by his own account', () => {
    expect(s.entries.find((e) => e.player === 'Andi')).toEqual({ player: 'Andi', amount: 20_000, holder: 'Andi · transfer', deposit: false, noShow: false });
    expect(s.chipIns).toEqual([{ player: 'Andi', holder: 'Andi · transfer', amount: 10_000 }]);
    expect(s.notes).toContain('Andi 30k: 20k own fee + 10k chip in');
    expect(plan.flagged).toEqual([]); // not a question: organizers always pay their price
  });

  it('the week’s total stays what the notes say', () => {
    const net = planLedger(plan)
      .filter((e) => e.kind === 'SESSION' && e.session.date === '2026-12-05')
      .reduce((sum, e) => sum + (e.kind === 'SESSION' ? summarizeSession(e.session).net : 0), 0);
    expect(net).toBe(30_000 + 30_000 + 20_000 + 20_000);
  });

  it('an organizer paying exactly their price has no chip in', () => {
    expect(s.entries.find((e) => e.player === 'Sinta')).toMatchObject({ amount: 20_000 });
    expect(plan.sessions.find((x) => x.date === '2026-11-28')!.chipIns).toEqual([]);
  });
});
