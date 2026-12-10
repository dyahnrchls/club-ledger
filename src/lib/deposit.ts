/**
 * A player's deposit, as the player page shows it: every top-up, use and correction with the
 * balance after it. Pure, so it is tested against depositBalance() in src/money.ts.
 */

export interface DepositInput {
  topups: { id: string; date: string; amount: number; holderId: string; imported: boolean }[];
  /** Sessions (not deleted) where this player's fee was paid from the deposit. */
  uses: { sessionId: string; date: string; amount: number; noShow: boolean; imported: boolean }[];
  corrections: { id: string; date: string; amount: number; note: string; by: string }[];
}

export type DepositLine =
  | { kind: 'topup'; id: string; date: string; amount: number; holderId: string; imported: boolean; balance: number }
  | { kind: 'use'; id: string; sessionId: string; date: string; amount: number; noShow: boolean; imported: boolean; balance: number }
  | { kind: 'correction'; id: string; date: string; amount: number; note: string; by: string; balance: number };

type WithoutBalance<T> = T extends unknown ? Omit<T, 'balance'> : never;
type Draft = WithoutBalance<DepositLine>;

/** Oldest first so the running balance adds up, returned newest first. On the same day, money comes in before it is used. */
export function depositHistory(input: DepositInput): { balance: number; lines: DepositLine[] } {
  const order = { topup: 0, correction: 1, use: 2 } as const;
  const drafts: Draft[] = [
    ...input.topups.map((t): Draft => ({ kind: 'topup', ...t })),
    ...input.uses.map((u): Draft => ({ kind: 'use', id: `use-${u.sessionId}`, ...u, amount: -u.amount })),
    ...input.corrections.map((c): Draft => ({ kind: 'correction', ...c })),
  ].sort((a, b) => a.date.slice(0, 10).localeCompare(b.date.slice(0, 10)) || order[a.kind] - order[b.kind] || a.date.localeCompare(b.date));

  let balance = 0;
  const lines = drafts.map((d) => {
    balance += d.amount;
    return { ...d, balance } as DepositLine;
  });
  return { balance, lines: lines.reverse() };
}

/** "Correct balance" to `target`: the one signed line to add, or null when it's already right. */
export function correctionAmount(current: number, target: number): number | null {
  const diff = target - current;
  return diff === 0 ? null : diff;
}

/** The top-up shortcuts: that many weeks at the player's price. */
export const WEEK_SHORTCUTS = [2, 4, 8] as const;
