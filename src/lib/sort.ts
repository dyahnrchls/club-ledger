/**
 * Sorting who paid: moving players between "not sorted", an account, and "didn't come".
 * Pure functions shared by the screen (instant feedback) and the server (saving).
 */
import { CLUB, DEPOSIT, type OtherMoneyKind, type PlayerType, type Session } from '../money.ts';

export interface SortEntry {
  id: string;
  playerId: string;
  name: string;
  type: PlayerType;
  /** What this session charges them. 0 when paid by deposit (counted when the deposit was paid). */
  amount: number;
  holderId: string | null;
  paidByDeposit: boolean;
  noShow: boolean;
  /** Their price today: what they're charged again when moved out of "Paid by deposit". */
  price?: number;
}

export interface HolderRef {
  id: string;
  name: string;
  /** An organizer's own account, or the club's cash box. */
  kind?: 'ORGANIZER' | 'CASH';
}

export type MoveTarget =
  | { kind: 'holder'; holderId: string }
  /** Paid from money the player topped up earlier. */
  /** Paid by a deposit counted in an earlier session: no amount today. */
  | { kind: 'deposit' }
  /** Back to "not sorted": came, hasn't paid. */
  | { kind: 'unsorted' }
  /** Didn't come and didn't pay: not counted at all. */
  | { kind: 'absent' }
  /** Paid but didn't come: the money stays with the club. Only for players who paid. */
  | { kind: 'paidNoShow' };

type Patch = Pick<SortEntry, 'holderId' | 'paidByDeposit' | 'noShow'>;

export function movePatch(target: Exclude<MoveTarget, { kind: 'paidNoShow' }>): Patch {
  switch (target.kind) {
    case 'holder':
      return { holderId: target.holderId, paidByDeposit: false, noShow: false };
    case 'deposit':
      return { holderId: null, paidByDeposit: true, noShow: false };
    case 'unsorted':
      return { holderId: null, paidByDeposit: false, noShow: false };
    case 'absent':
      return { holderId: null, paidByDeposit: false, noShow: true };
  }
}

export const isPaid = (e: Pick<SortEntry, 'holderId' | 'paidByDeposit'>) => e.holderId !== null || e.paidByDeposit;

/**
 * The amount after a move: 0 into "Paid by deposit"; out of it, their price again
 * (the price today, since the session's own price was never charged). Otherwise unchanged.
 */
export function amountAfterMove(e: Pick<SortEntry, 'amount' | 'paidByDeposit' | 'price'>, target: MoveTarget): number {
  if (target.kind === 'deposit') return 0;
  if (e.paidByDeposit && target.kind !== 'paidNoShow') return e.price ?? e.amount;
  return e.amount;
}

export function applyMove(entries: SortEntry[], ids: string[], target: MoveTarget): SortEntry[] {
  const selected = new Set(ids);
  return entries.map((e) => {
    if (!selected.has(e.id)) return e;
    if (target.kind === 'paidNoShow') return isPaid(e) ? { ...e, noShow: true } : e;
    return { ...e, ...movePatch(target), amount: amountAfterMove(e, target) };
  });
}

/** "Paid, didn't come" only makes sense when everyone selected has paid. */
export function canMarkPaidNoShow(entries: SortEntry[], ids: string[]): boolean {
  const selected = new Set(ids);
  const chosen = entries.filter((e) => selected.has(e.id));
  return chosen.length > 0 && chosen.every((e) => isPaid(e) && !e.noShow);
}

export function isMoveTarget(value: unknown): value is MoveTarget {
  if (!value || typeof value !== 'object') return false;
  const v = value as { kind?: unknown; holderId?: unknown };
  if (v.kind === 'holder') return typeof v.holderId === 'string' && v.holderId.length > 0;
  return v.kind === 'deposit' || v.kind === 'unsorted' || v.kind === 'absent' || v.kind === 'paidNoShow';
}

export interface Groups {
  unsorted: SortEntry[];
  holders: { holder: HolderRef; entries: SortEntry[]; total: number; noShows: number }[];
  deposit: SortEntry[];
  absent: SortEntry[];
}

const byName = (a: SortEntry, b: SortEntry) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export function groupEntries(entries: SortEntry[], holders: HolderRef[]): Groups {
  const sorted = [...entries].sort(byName);
  return {
    unsorted: sorted.filter((e) => !isPaid(e) && !e.noShow),
    absent: sorted.filter((e) => !isPaid(e) && e.noShow),
    deposit: sorted.filter((e) => e.paidByDeposit),
    holders: holders.map((holder) => {
      const mine = sorted.filter((e) => !e.paidByDeposit && e.holderId === holder.id);
      return {
        holder,
        entries: mine,
        total: mine.reduce((sum, e) => sum + e.amount, 0),
        noShows: mine.filter((e) => e.noShow).length,
      };
    }),
  };
}

/** In the shape the money rules (src/money.ts) work with. */
export function toMoneySession(
  id: string,
  date: string,
  entries: Pick<SortEntry, 'playerId' | 'amount' | 'holderId' | 'paidByDeposit' | 'noShow'>[],
  expenses: { category: string; amount: number; holderId: string | null }[],
  deletedAt: string | null = null,
  adjustments: { amount: number; note: string; holderId: string; kind?: OtherMoneyKind }[] = [],
): Session {
  return {
    id,
    date,
    deletedAt,
    entries: entries.map((e) => ({
      playerId: e.playerId,
      amount: e.amount,
      noShow: e.noShow,
      paidTo: e.paidByDeposit ? DEPOSIT : e.holderId,
    })),
    expenses: expenses.map((x) => ({ category: x.category, amount: x.amount, paidFrom: x.holderId ?? CLUB })),
    adjustments: adjustments.map((a) => ({ amount: a.amount, note: a.note, paidTo: a.holderId, kind: a.kind })),
  };
}
