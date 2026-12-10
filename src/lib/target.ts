/**
 * The weekly target and chip-ins: when everyone is sorted and the week's net is under the
 * club's target, organizers can cover the gap. Skipping is fine: a week below target is allowed.
 * Organizers still pay the member price for themselves; a chip in is a separate line.
 */

/** How far the net is under the target; 0 when reached (or no target). */
export function shortOfTarget(net: number, target: number): number {
  return target > 0 && net < target ? target - net : 0;
}

/** Split whole rupiah as evenly as possible: 30.001 between two → 15.001 + 15.000. */
export function splitEvenly(total: number, parts: number): number[] {
  if (parts <= 0 || total <= 0) return [];
  const base = Math.floor(total / parts);
  const extra = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

export type ChipInChoice =
  | { kind: 'one'; holderId: string }
  | { kind: 'split' }
  /** Any amounts per organizer: they don't have to add up to the gap. */
  | { kind: 'custom'; amounts: Record<string, number> };

/** What to save for a choice: one line per organizer who chips in (amounts over 0 only). */
export function chipInRows(choice: ChipInChoice, short: number, organizers: string[]): { holderId: string; amount: number }[] {
  switch (choice.kind) {
    case 'one':
      return organizers.includes(choice.holderId) && short > 0 ? [{ holderId: choice.holderId, amount: short }] : [];
    case 'split':
      return splitEvenly(short, organizers.length).map((amount, i) => ({ holderId: organizers[i]!, amount }));
    case 'custom':
      return organizers.flatMap((holderId) => {
        const amount = choice.amounts[holderId] ?? 0;
        return Number.isInteger(amount) && amount > 0 ? [{ holderId, amount }] : [];
      });
  }
}

/** Chip-ins of the sessions in one month (ISO "2026-12"), for "covered by organizers this month". */
export function coveredInMonth(rows: { date: string; kind: string; amount: number }[], month: string): number {
  return rows.filter((r) => r.kind === 'CHIP_IN' && r.date.startsWith(month)).reduce((s, r) => s + r.amount, 0);
}
