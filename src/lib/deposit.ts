/**
 * Simple deposits: no balance to keep up to date.
 *
 * A deposit is other money, counted once in the session where it's paid (who, amount, who
 * received it, optionally for how many weeks). Sessions it pays for list the player under
 * "Paid by deposit" with no amount. "2 of 4 weeks used" is counted from those sessions.
 * When the weeks run out, the organizers just add a new deposit.
 */

export interface DepositPaid {
  amount: number;
  /** As said when it was paid; null: worked out from the price. */
  weeks: number | null;
  /** ISO date of the session it was paid at. */
  date: string;
}

/** Weeks a deposit is for: as said, else how many of today's price it covers (at least 1). */
export function weeksFor(deposit: Pick<DepositPaid, 'amount' | 'weeks'>, price: number): number {
  if (deposit.weeks && deposit.weeks > 0) return deposit.weeks;
  return price > 0 ? Math.max(1, Math.floor(deposit.amount / price)) : 1;
}

export interface DepositStatus {
  last: DepositPaid;
  weeks: number;
  /** True when the weeks weren't said and were worked out from the price. */
  guessed: boolean;
  /** Sessions paid by this deposit. */
  used: number;
  usedDates: string[];
  left: number;
}

/** The player's latest deposit and how much of it is used, from the sessions marked "Paid by deposit". */
export function depositStatus(deposits: DepositPaid[], paidByDepositDates: string[], price: number): DepositStatus | null {
  if (deposits.length === 0) return null;
  const sorted = deposits.map((deposit, index) => ({ deposit, index })).sort((a, b) => a.deposit.date.localeCompare(b.deposit.date) || a.index - b.index);
  const last = sorted.at(-1)!.deposit;
  const day = last.date.slice(0, 10);
  const dates = paidByDepositDates.map((date) => date.slice(0, 10));
  let sameDayUsesCoveredEarlier = 0;
  const previous = sorted.at(-2)?.deposit;
  if (previous) {
    const previousDay = previous.date.slice(0, 10);
    const previousUsesBeforeLast = dates.filter((date) => date >= previousDay && date < day).length;
    const remainingPreviousWeeks = weeksFor(previous, price) - previousUsesBeforeLast;
    const sameDayUses = dates.filter((date) => date === day).length;
    if (remainingPreviousWeeks > 0 && sameDayUses >= remainingPreviousWeeks) {
      sameDayUsesCoveredEarlier = remainingPreviousWeeks;
    }
  }
  let sameDayUsesToSkip = sameDayUsesCoveredEarlier;
  const usedDates = dates.filter((date) => {
    if (date < day) return false;
    if (date === day && sameDayUsesToSkip > 0) {
      sameDayUsesToSkip--;
      return false;
    }
    return true;
  });
  const used = usedDates.length;
  const weeks = weeksFor(last, price);
  return { last, weeks, guessed: !(last.weeks && last.weeks > 0), used, usedDates, left: Math.max(0, weeks - used) };
}

/**
 * Players whose deposit still has weeks left: on import they go straight to "Paid by deposit".
 * `deposits` and `used` are per player id; `price` gives each player's price today.
 */
export function playersWithDeposit(
  deposits: Map<string, DepositPaid[]>,
  used: Map<string, string[]>,
  price: (playerId: string) => number,
): Set<string> {
  const out = new Set<string>();
  for (const [playerId, list] of deposits) {
    const status = depositStatus(list, used.get(playerId) ?? [], price(playerId));
    if (status && status.left > 0) out.add(playerId);
  }
  return out;
}

/** "2 of 4 weeks used". */
export function weeksText(status: Pick<DepositStatus, 'used' | 'weeks'>): string {
  return `${status.used} of ${status.weeks} week${status.weeks === 1 ? '' : 's'} used`;
}
