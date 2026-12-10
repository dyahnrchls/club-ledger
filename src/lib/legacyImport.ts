/**
 * Turns the old weekly notes (see src/parse/legacyNotes.ts) into what the app saves:
 * players, sessions with who paid whom, the court cost, and deposit top-ups.
 *
 * Pass 1 only: one-off money (subsidies, photographer, chip-ins, transfers between
 * organizers, money leaving the club) is added later, week by week.
 */
import { CASH, DEPOSIT, UNKNOWN, type LegacyEntry, type LegacySession } from '../parse/legacyNotes.ts';
import { DEPOSIT as PAID_BY_DEPOSIT, type LedgerEvent, type PlayerType } from '../money.ts';

/**
 * What a flagged line's money was:
 * - "topup": all of it into the deposit. The line doesn't count as playing (if they played, they're listed elsewhere).
 * - "topup+today": today's fee, the rest into the deposit.
 * - "payment": an ordinary payment of the whole amount for today.
 */
export type PaymentChoice = 'topup' | 'topup+today' | 'payment';
export const PAYMENT_CHOICES: readonly PaymentChoice[] = ['topup', 'topup+today', 'payment'];

/** A line the organizer must answer: a big amount (2× the price or more) or a note about a deposit. */
export interface FlaggedLine {
  date: string;
  /** The line as written, lowercase: the key for its answer in `paymentChoices`. */
  line: string;
  player: string;
  amount: number | null;
  price: number;
  reason: 'amount' | 'note';
  choice: PaymentChoice | null;
  /** What the old automatic rules would have done, to help answer. */
  suggested: PaymentChoice | null;
}

export interface LegacyConfig {
  /** Section key in the notes ("al", "dy", CASH) → account name in the app. */
  holders: Record<string, string>;
  /** Section key used for a list written without a heading. */
  unknownDefault: string;
  /** A date whose unheaded list means something else: a section key, or "unpaid". */
  unknownByDate?: Record<string, string>;
  /** Per date, per name (as written, lowercase): the section key it belongs to. */
  sectionByName?: Record<string, Record<string, string>>;
  /** Lowercase name in the notes → the player's name in the app (e.g. "al" → "Alyssa"). */
  aliases?: Record<string, string>;
  prices: Record<PlayerType, number>;
  courtCost: number;
  /** Account the court cost is paid from. */
  courtHolder: string;
  /** Sessions after this date (ISO) are skipped: written ahead of time. */
  skipAfter?: string;
  /** Answers for flagged lines: per date, per line as written (lowercase, e.g. "rio 120k"). */
  paymentChoices?: Record<string, Record<string, PaymentChoice>>;
}

export interface PlannedEntry {
  player: string;
  amount: number;
  /** Account name, or null for unpaid / paid by deposit. */
  holder: string | null;
  deposit: boolean;
  noShow: boolean;
}

export interface PlannedSession {
  date: string;
  entries: PlannedEntry[];
  topups: { player: string; holder: string; amount: number }[];
  /** An organizer paying more than their own price: the extra is a chip in, by their own account. */
  chipIns: { player: string; holder: string; amount: number }[];
  expenses: { category: string; amount: number; holder: string }[];
  notes: string[];
}

export interface LegacyPlan {
  sessions: PlannedSession[];
  players: { name: string; type: PlayerType }[];
  skipped: { date: string; reason: string }[];
  /** Every flagged line, answered or not. Unanswered ones are left out of the sessions: don't save until there are none. */
  flagged: FlaggedLine[];
  /** Answers in the config that match no flagged line (a typo, or the notes changed). */
  unusedChoices: { date: string; line: string }[];
}

/** Flagged lines still waiting for an answer. */
export const pendingLines = (plan: LegacyPlan) => plan.flagged.filter((f) => f.choice === null);

export const lineKey = (rawName: string) => rawName.trim().toLowerCase().replace(/\s+/g, ' ');
const DEPOSIT_NOTE = /\bdepo(sit)?\b/i;

const UNPAID = 'unpaid';

const titleCase = (s: string) => s.replace(/(^|[\s/-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

/** The player an entry is about, as shown in the app. Guests get their host's name: "Ammar +1". */
export function playerName(entry: Pick<LegacyEntry, 'name' | 'plusOneOf'>, aliases: Record<string, string> = {}): string {
  const base = (raw: string) => {
    const key = raw.trim().toLowerCase().replace(/\s+utang$/, '');
    return aliases[key] ?? titleCase(key);
  };
  if (entry.plusOneOf) {
    const n = entry.name.match(/\+\s*(\d+)\s*$/)?.[1] ?? '1';
    return `${base(entry.plusOneOf)} +${n}`;
  }
  return base(entry.name);
}

export function planLegacyImport(sessions: LegacySession[], config: LegacyConfig): LegacyPlan {
  const aliases = config.aliases ?? {};
  const skipped: LegacyPlan['skipped'] = [];
  const kept = sessions.filter((s) => {
    if (config.skipAfter && s.date > config.skipAfter) {
      skipped.push({ date: s.date, reason: 'written ahead of time' });
      return false;
    }
    if (s.entries.length === 0) {
      skipped.push({ date: s.date, reason: 'no players listed' });
      return false;
    }
    return true;
  });

  // Members are the people who ever paid the member price; deposit users ever appear under "deposit".
  const members = new Set<string>();
  const depositUsers = new Set<string>();
  for (const s of kept) {
    for (const e of s.entries) {
      const name = playerName(e, aliases);
      if (e.section === DEPOSIT || /\butang$/.test(e.name)) depositUsers.add(name);
      else if (e.amount === config.prices.MEMBER) members.add(name);
    }
  }
  const typeOf = (name: string): PlayerType => (members.has(name) ? 'MEMBER' : 'RECLUB');

  const holderFor = (date: string, entry: LegacyEntry): string | null | typeof DEPOSIT => {
    if (entry.section === DEPOSIT || /\butang$/.test(entry.name)) return DEPOSIT;
    let key = entry.section;
    if (key === UNKNOWN) {
      key = config.sectionByName?.[date]?.[entry.name] ?? config.unknownByDate?.[date] ?? config.unknownDefault;
    }
    if (key === UNPAID) return null;
    const holder = config.holders[key];
    if (!holder) throw new Error(`${date}: no account set for the "${key}" list (${entry.rawName})`);
    return holder;
  };

  // Organizers are the people with their own "<name> · transfer" account: "al 30" is Alyssa.
  const organizerHolder = new Map(
    Object.values(config.holders)
      .filter((h) => / · transfer$/.test(h))
      .map((h) => [h.replace(/ · transfer$/, '').toLowerCase(), h]),
  );

  const flagged: FlaggedLine[] = [];
  const usedChoices = new Set<string>();
  const choiceFor = (date: string, line: string): PaymentChoice | null => {
    const c = config.paymentChoices?.[date]?.[line];
    if (c === undefined) return null;
    if (!PAYMENT_CHOICES.includes(c)) throw new Error(`${date}: "${line}" has answer "${c}"; use ${PAYMENT_CHOICES.join(', ')}`);
    usedChoices.add(`${date}\n${line}`);
    return c;
  };

  const planned = kept.map((s): PlannedSession => {
    const out: PlannedSession = {
      date: s.date,
      entries: [],
      topups: [],
      chipIns: [],
      expenses: config.courtCost > 0 ? [{ category: 'GOR', amount: config.courtCost, holder: config.courtHolder }] : [],
      notes: [],
    };
    const timesListed = new Map<string, number>();
    for (const e of s.entries) {
      const name = playerName(e, aliases);
      timesListed.set(name, (timesListed.get(name) ?? 0) + 1);
    }
    const attended = new Set<string>();

    for (const e of s.entries) {
      const name = playerName(e, aliases);
      const price = config.prices[typeOf(name)];
      const where = holderFor(s.date, e);

      if (where === DEPOSIT) {
        if (attended.has(name)) continue;
        attended.add(name);
        // Paid by deposit adds nothing: the deposit was counted as other money when it was paid.
        out.entries.push({ player: name, amount: 0, holder: null, deposit: true, noShow: e.noShow });
        if (/\butang$/.test(e.name)) out.notes.push(`${name}: "utang", counted as paid from deposit`);
        continue;
      }

      // An organizer pays the member price for themselves; anything above it is a chip in.
      const own = organizerHolder.get(name.toLowerCase());
      if (where && own && e.amount !== null && e.amount > price && !attended.has(name)) {
        attended.add(name);
        out.entries.push({ player: name, amount: price, holder: where, deposit: false, noShow: e.noShow });
        out.chipIns.push({ player: name, holder: own, amount: e.amount - price });
        out.notes.push(`${name} ${e.amount / 1000}k: ${price / 1000}k own fee + ${(e.amount - price) / 1000}k chip in`);
        continue;
      }

      // A big amount, or a note about a deposit: the organizer says what it was.
      let answeredPayment = false;
      const reason = !where ? null : e.amount !== null && e.amount >= 2 * price ? 'amount' : e.note && DEPOSIT_NOTE.test(e.note) ? 'note' : null;
      if (where && reason) {
        const line = lineKey(e.rawName);
        const listedTwice = (timesListed.get(name) ?? 0) > 1;
        const choice = choiceFor(s.date, line);
        const suggested: PaymentChoice | null =
          depositUsers.has(name) && (listedTwice || attended.has(name)) ? 'topup' : depositUsers.has(name) || reason === 'note' ? 'topup+today' : null;
        flagged.push({ date: s.date, line, player: name, amount: e.amount, price, reason, choice, suggested });
        if (!choice) continue;

        if (choice !== 'payment' && e.amount === null) throw new Error(`${s.date}: "${line}" has no amount to put in the deposit`);
        if (choice === 'topup') {
          out.topups.push({ player: name, holder: where, amount: e.amount! });
          out.notes.push(`${name} ${e.amount! / 1000}k: all into the deposit (your answer)`);
          continue;
        }
        if (choice === 'topup+today') {
          if (e.amount! <= price) throw new Error(`${s.date}: "${line}" is not more than today’s ${price / 1000}k; pick topup or payment`);
          if (attended.has(name)) throw new Error(`${s.date}: ${name} is already in today’s session; pick topup for "${line}"`);
          attended.add(name);
          out.entries.push({ player: name, amount: price, holder: where, deposit: false, noShow: e.noShow });
          out.topups.push({ player: name, holder: where, amount: e.amount! - price });
          out.notes.push(`${name} ${e.amount! / 1000}k: ${price / 1000}k today + ${(e.amount! - price) / 1000}k deposit (your answer)`);
          continue;
        }
        out.notes.push(`${name} ${(e.amount ?? price) / 1000}k: a normal payment (your answer)`);
        answeredPayment = true; // saved as a normal payment, below
      }

      // "ronaldo 45k": today's fee, the rest into the deposit. Listed twice: the big one is all deposit.
      else if (where && depositUsers.has(name) && e.amount !== null && e.amount > price) {
        const listedTwice = (timesListed.get(name) ?? 0) > 1;
        const topup = listedTwice ? e.amount : e.amount - price;
        out.topups.push({ player: name, holder: where, amount: topup });
        out.notes.push(`${name} ${e.amount / 1000}k: ${listedTwice ? '' : `${price / 1000}k today + `}${topup / 1000}k deposit`);
        if (listedTwice) continue;
        attended.add(name);
        out.entries.push({ player: name, amount: price, holder: where, deposit: false, noShow: e.noShow });
        continue;
      }

      // Already paid from their deposit today and listed again under an account: they topped it up.
      if (where && !answeredPayment && attended.has(name) && depositUsers.has(name)) {
        const amount = e.amount ?? price;
        out.topups.push({ player: name, holder: where, amount });
        out.notes.push(`${name} listed again under ${where}: ${amount / 1000}k into the deposit`);
        continue;
      }

      let player = name;
      if (attended.has(name)) {
        let n = 2;
        while (attended.has(`${name} (${n})`)) n++;
        player = `${name} (${n})`;
        out.notes.push(`"${e.rawName}" listed again: saved as ${player}`);
      }
      attended.add(player);
      out.entries.push({ player, amount: e.amount ?? price, holder: where, deposit: false, noShow: e.noShow });
    }

    if (s.entries.some((e) => e.section === UNKNOWN)) {
      const used = config.unknownByDate?.[s.date] ?? config.unknownDefault;
      out.notes.push(`list without a heading counted as ${used === UNPAID ? 'unpaid' : (config.holders[used] ?? used)}`);
    }
    return out;
  });

  const names = new Set(planned.flatMap((s) => [...s.entries.map((e) => e.player), ...s.topups.map((t) => t.player)]));
  const players = [...names]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, type: typeOf(name.replace(/ \(\d+\)$/, '')) }));

  const unusedChoices = Object.entries(config.paymentChoices ?? {}).flatMap(([date, lines]) =>
    Object.keys(lines)
      .filter((line) => !usedChoices.has(`${date}\n${line}`))
      .map((line) => ({ date, line })),
  );

  return { sessions: planned, players, skipped, flagged, unusedChoices };
}

/**
 * The plan as the app's ledger events, players and accounts by name: what saving it would give,
 * so depositBalance() and clubBalance() can be checked before anything is written.
 */
export function planLedger(plan: LegacyPlan): LedgerEvent[] {
  return plan.sessions.map(
    (s): LedgerEvent => ({
      kind: 'SESSION',
      session: {
        id: s.date,
        date: s.date,
        entries: s.entries.map((e) => ({
          playerId: e.player,
          paidTo: e.deposit ? PAID_BY_DEPOSIT : e.holder,
          amount: e.amount,
          noShow: e.noShow,
        })),
        expenses: s.expenses.map((x) => ({ category: x.category, amount: x.amount, paidFrom: x.holder })),
        // Deposits and chip-ins: other money of the session they were paid at.
        adjustments: [
          ...s.topups.map((t) => ({ kind: 'DEPOSIT' as const, amount: t.amount, note: `Deposit ${t.player}`, paidTo: t.holder })),
          ...s.chipIns.map((c) => ({ kind: 'CHIP_IN' as const, amount: c.amount, note: `Chip in ${c.player}`, paidTo: c.holder })),
        ],
      },
    }),
  );
}

export { CASH };
