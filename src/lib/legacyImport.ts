/**
 * Turns the old weekly notes (see src/parse/legacyNotes.ts) into what the app saves:
 * players, sessions with who paid whom, the court cost, and deposit top-ups.
 *
 * Pass 1 only: one-off money (subsidies, photographer, chip-ins, transfers between
 * organizers, money leaving the club) is added later, week by week.
 */
import { CASH, DEPOSIT, UNKNOWN, type LegacyEntry, type LegacySession } from '../parse/legacyNotes.ts';
import type { PlayerType } from '../money.ts';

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
  expenses: { category: string; amount: number; holder: string }[];
  notes: string[];
}

export interface LegacyPlan {
  sessions: PlannedSession[];
  players: { name: string; type: PlayerType }[];
  skipped: { date: string; reason: string }[];
}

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

  const planned = kept.map((s): PlannedSession => {
    const out: PlannedSession = {
      date: s.date,
      entries: [],
      topups: [],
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
        out.entries.push({ player: name, amount: e.amount ?? price, holder: null, deposit: true, noShow: e.noShow });
        if (/\butang$/.test(e.name)) out.notes.push(`${name}: "utang", counted as paid from deposit`);
        continue;
      }

      // "ronaldo 120k": today's fee, the rest into the deposit. Listed twice: the big one is all deposit.
      if (where && depositUsers.has(name) && e.amount !== null && e.amount > price) {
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
      if (where && attended.has(name) && depositUsers.has(name)) {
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

  return { sessions: planned, players, skipped };
}

export { CASH };
