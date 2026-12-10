/**
 * Money rules for the club. Pure functions, no database: easy to test.
 *
 * All amounts are whole rupiah (integers). Never use decimals for money.
 */

export type PlayerType = 'MEMBER' | 'RECLUB';

/** Members pay 20k, everyone who joins through Reclub pays 30k. */
export const DEFAULT_PRICES: Record<PlayerType, number> = {
  MEMBER: 20_000,
  RECLUB: 30_000,
};

/** Where money sits: one id per account the club uses, e.g. each organizer's bank account and a cash box. */
export type HolderId = string;

/** Money out with no account named: taken from the one club balance. */
export const CLUB = 'CLUB' as const;

/** Paid earlier from a deposit, so no new money comes in today. */
export const DEPOSIT = 'DEPOSIT' as const;

export interface Player {
  id: string;
  name: string;
  type: PlayerType;
  /** Set only for a player with a special fixed price. */
  priceOverride?: number | null;
}

export interface AttendanceEntry {
  playerId: string;
  /** Who received the money. null = not sorted yet, which means unpaid. */
  paidTo: HolderId | typeof DEPOSIT | null;
  /** Price for this session, copied in when the player is added. */
  amount: number;
  /** Paid but didn't come: the money stays with the club. */
  noShow: boolean;
}

export interface Expense {
  category: string;
  amount: number;
  paidFrom: HolderId;
}

/** Other money in (+) or out (−) at a session: chip-ins, subsidies, corrections. */
export interface Adjustment {
  amount: number;
  note: string;
  paidTo: HolderId;
}

export interface Session {
  id: string;
  date: string; // ISO date, e.g. "2026-12-05"
  entries: AttendanceEntry[];
  expenses: Expense[];
  adjustments?: Adjustment[];
  deletedAt?: string | null;
}

export const GOR_COST = 110_000;

/** Adjustments can be negative, but are still whole rupiah. */
export function assertSigned(amount: number): void {
  if (!Number.isInteger(amount)) throw new Error(`Invalid amount: ${amount}. Use whole rupiah.`);
}

export function assertAmount(amount: number): void {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new Error(`Invalid amount: ${amount}. Use whole rupiah, 0 or more.`);
  }
}

export function priceFor(player: Player, prices = DEFAULT_PRICES): number {
  return player.priceOverride ?? prices[player.type];
}

/** Every new session starts with the weekly GOR cost. */
export function defaultExpenses(paidFrom: HolderId): Expense[] {
  return [{ category: 'GOR', amount: GOR_COST, paidFrom }];
}

export interface SessionSummary {
  collectedByHolder: Record<HolderId, number>;
  /** New money that came in for this session. */
  collected: number;
  /** Paid from deposits that were already counted when topped up. */
  depositUsed: number;
  expenses: number;
  /** Sum of other money in (+) and out (−). */
  adjustments: number;
  /** collected − expenses + adjustments. Matches "total pendapatan" in the old notes. */
  net: number;
  /** Came but nobody received their money yet. */
  unpaid: string[];
  /** Everyone who actually came (paid or not). */
  attended: string[];
}

export function summarizeSession(session: Session): SessionSummary {
  const collectedByHolder: Record<HolderId, number> = {};
  let depositUsed = 0;
  const unpaid: string[] = [];
  const attended: string[] = [];

  for (const e of session.entries) {
    assertAmount(e.amount);
    if (!e.noShow) attended.push(e.playerId);
    if (e.paidTo === null) {
      if (!e.noShow) unpaid.push(e.playerId);
    } else if (e.paidTo === DEPOSIT) {
      depositUsed += e.amount;
    } else {
      collectedByHolder[e.paidTo] = (collectedByHolder[e.paidTo] ?? 0) + e.amount;
    }
  }

  let expenses = 0;
  for (const x of session.expenses) {
    assertAmount(x.amount);
    expenses += x.amount;
  }

  let adjustments = 0;
  for (const a of session.adjustments ?? []) {
    assertSigned(a.amount);
    adjustments += a.amount;
  }

  const collected = Object.values(collectedByHolder).reduce((a, b) => a + b, 0);
  return { collectedByHolder, collected, depositUsed, expenses, adjustments, net: collected - expenses + adjustments, unpaid, attended };
}

/** Everything that changes the club's money. */
export type LedgerEvent =
  | { kind: 'SESSION'; session: Session }
  | { kind: 'DEPOSIT_TOPUP'; playerId: string; amount: number; paidTo: HolderId }
  /** "Correct balance": changes only the player's deposit (signed), never the club's money. */
  | { kind: 'DEPOSIT_CORRECTION'; playerId: string; amount: number; note: string }
  /** Moving money between holders (e.g. the kas goes over 2jt and moves to another organizer). Total doesn't change. */
  | { kind: 'TRANSFER'; from: HolderId; to: HolderId; amount: number }
  /** Money leaving the club ("uang keluar"). */
  | { kind: 'OUTFLOW'; from: HolderId; amount: number; note: string }
  /** Other money in (+) or out (−) not tied to a session, e.g. the opening balance. */
  | { kind: 'ADJUSTMENT'; holder: HolderId; amount: number; note: string };

const isLive = (e: LedgerEvent) => e.kind !== 'SESSION' || !e.session.deletedAt;

export interface ClubBalance {
  total: number;
  byHolder: Record<HolderId, number>;
}

/** The balance is always calculated from events, never stored, so edits can't make it wrong. */
export function clubBalance(events: LedgerEvent[]): ClubBalance {
  const byHolder: Record<HolderId, number> = {};
  const add = (h: HolderId, n: number) => {
    byHolder[h] = (byHolder[h] ?? 0) + n;
  };

  for (const ev of events.filter(isLive)) {
    switch (ev.kind) {
      case 'SESSION': {
        const s = summarizeSession(ev.session);
        for (const [h, n] of Object.entries(s.collectedByHolder)) add(h, n);
        for (const x of ev.session.expenses) add(x.paidFrom, -x.amount);
        for (const a of ev.session.adjustments ?? []) add(a.paidTo, a.amount);
        break;
      }
      case 'DEPOSIT_TOPUP':
        assertAmount(ev.amount);
        add(ev.paidTo, ev.amount);
        break;
      case 'TRANSFER':
        assertAmount(ev.amount);
        add(ev.from, -ev.amount);
        add(ev.to, ev.amount);
        break;
      case 'OUTFLOW':
        assertAmount(ev.amount);
        add(ev.from, -ev.amount);
        break;
      case 'ADJUSTMENT':
        assertSigned(ev.amount);
        add(ev.holder, ev.amount);
        break;
      case 'DEPOSIT_CORRECTION':
        assertSigned(ev.amount); // no money moved: the deposit only
        break;
    }
  }

  const total = Object.values(byHolder).reduce((a, b) => a + b, 0);
  return { total, byHolder };
}

/** Every player's deposit balance at once (players with no deposit activity are left out). */
export function depositBalances(events: LedgerEvent[]): Record<string, number> {
  const balances: Record<string, number> = {};
  const add = (playerId: string, n: number) => {
    balances[playerId] = (balances[playerId] ?? 0) + n;
  };
  for (const ev of events.filter(isLive)) {
    if (ev.kind === 'DEPOSIT_TOPUP' || ev.kind === 'DEPOSIT_CORRECTION') add(ev.playerId, ev.amount);
    if (ev.kind === 'SESSION') {
      for (const e of ev.session.entries) if (e.paidTo === DEPOSIT) add(e.playerId, -e.amount);
    }
  }
  return balances;
}

/** Top-ups and corrections minus sessions paid from the deposit (deleted sessions give it back). */
export function depositBalance(playerId: string, events: LedgerEvent[]): number {
  let balance = 0;
  for (const ev of events.filter(isLive)) {
    if ((ev.kind === 'DEPOSIT_TOPUP' || ev.kind === 'DEPOSIT_CORRECTION') && ev.playerId === playerId) balance += ev.amount;
    if (ev.kind === 'SESSION') {
      for (const e of ev.session.entries) {
        if (e.playerId === playerId && e.paidTo === DEPOSIT) balance -= e.amount;
      }
    }
  }
  return balance;
}

/**
 * Per-holder sums, as the database adds them up (see src/lib/ledger.ts), for live sessions only.
 * Each is 0 or more except adjustments, which are signed.
 */
export interface HolderTotals {
  /** Session fees paid to a holder (not from a deposit). No-shows who paid count too. */
  collected: Record<HolderId, number>;
  expenses: Record<HolderId, number>;
  adjustments: Record<HolderId, number>;
  topups: Record<HolderId, number>;
  transfersOut: Record<HolderId, number>;
  transfersIn: Record<HolderId, number>;
  outflows: Record<HolderId, number>;
}

/** The same balance as clubBalance(), from sums instead of every event (test/ledgerSql.test.ts checks this). */
export function balanceFromTotals(t: HolderTotals): ClubBalance {
  const byHolder: Record<HolderId, number> = {};
  const apply = (sums: Record<HolderId, number>, sign: 1 | -1) => {
    for (const [h, n] of Object.entries(sums)) byHolder[h] = (byHolder[h] ?? 0) + sign * n;
  };
  apply(t.collected, 1);
  apply(t.expenses, -1);
  apply(t.adjustments, 1);
  apply(t.topups, 1);
  apply(t.transfersOut, -1);
  apply(t.transfersIn, 1);
  apply(t.outflows, -1);
  const total = Object.values(byHolder).reduce((a, b) => a + b, 0);
  return { total, byHolder };
}

/** The same as depositBalances(), from per-player sums of top-ups, corrections and sessions paid from the deposit. */
export function depositsFromTotals(
  topups: Record<string, number>,
  used: Record<string, number>,
  corrections: Record<string, number> = {},
): Record<string, number> {
  const balances: Record<string, number> = { ...topups };
  for (const [p, n] of Object.entries(corrections)) balances[p] = (balances[p] ?? 0) + n;
  for (const [p, n] of Object.entries(used)) balances[p] = (balances[p] ?? 0) - n;
  return balances;
}

/** How many more sessions a deposit pays for at this price. */
export function sessionsLeft(balance: number, price: number): number {
  return price > 0 && balance > 0 ? Math.floor(balance / price) : 0;
}
