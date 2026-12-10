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

/** Paid by a deposit counted in an earlier session: adds nothing today. */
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

export type OtherMoneyKind = 'DEPOSIT' | 'CHIP_IN' | 'OTHER';

/**
 * "Other money" at a session, in (+) or out (−): deposits (counted once, when paid),
 * chip-ins from organizers, and anything else (a sponsor, a difference to the old notes).
 */
export interface Adjustment {
  amount: number;
  note: string;
  paidTo: HolderId;
  kind?: OtherMoneyKind;
}

export interface Session {
  id: string;
  date: string; // ISO date, e.g. "2026-12-05"
  entries: AttendanceEntry[];
  expenses: Expense[];
  adjustments?: Adjustment[];
  deletedAt?: string | null;
}

/** Defaults for a new club; each club changes them in Settings. */
export const DEFAULT_FIXED_COST = { name: 'GOR', amount: 110_000 };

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

/** Every new session starts with the club's weekly fixed cost (court rent). */
export function defaultExpenses(paidFrom: HolderId, cost = DEFAULT_FIXED_COST): Expense[] {
  return [{ category: cost.name, amount: cost.amount, paidFrom }];
}

export interface SessionSummary {
  collectedByHolder: Record<HolderId, number>;
  /** Player fees that came in for this session. Paid by deposit adds 0. */
  collected: number;
  /** How many players were paid by a deposit (no money today). */
  paidByDeposit: number;
  expenses: number;
  /** Sum of other money in (+) and out (−), deposits and chip-ins included. */
  adjustments: number;
  /** The same, by kind, for the totals card. */
  otherByKind: Record<OtherMoneyKind, number>;
  /** collected − expenses + other money. Matches "total pendapatan" in the old notes. */
  net: number;
  /** Came but nobody received their money yet. */
  unpaid: string[];
  /** Everyone who actually came (paid or not). */
  attended: string[];
}

export function summarizeSession(session: Session): SessionSummary {
  const collectedByHolder: Record<HolderId, number> = {};
  let paidByDeposit = 0;
  const unpaid: string[] = [];
  const attended: string[] = [];

  for (const e of session.entries) {
    assertAmount(e.amount);
    if (!e.noShow) attended.push(e.playerId);
    if (e.paidTo === null) {
      if (!e.noShow) unpaid.push(e.playerId);
    } else if (e.paidTo === DEPOSIT) {
      paidByDeposit++; // counted once, as other money, in the session the deposit was paid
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
  const otherByKind: Record<OtherMoneyKind, number> = { DEPOSIT: 0, CHIP_IN: 0, OTHER: 0 };
  for (const a of session.adjustments ?? []) {
    assertSigned(a.amount);
    adjustments += a.amount;
    otherByKind[a.kind ?? 'OTHER'] += a.amount;
  }

  const collected = Object.values(collectedByHolder).reduce((a, b) => a + b, 0);
  return { collectedByHolder, collected, paidByDeposit, expenses, adjustments, otherByKind, net: collected - expenses + adjustments, unpaid, attended };
}

/** Everything that changes the club's money. */
export type LedgerEvent =
  | { kind: 'SESSION'; session: Session }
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
    }
  }

  const total = Object.values(byHolder).reduce((a, b) => a + b, 0);
  return { total, byHolder };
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
  apply(t.transfersOut, -1);
  apply(t.transfersIn, 1);
  apply(t.outflows, -1);
  const total = Object.values(byHolder).reduce((a, b) => a + b, 0);
  return { total, byHolder };
}
