/**
 * Pass 2 of the old-notes import: make the money match the notes.
 *
 * The notes give, for each week, how much the kas went up. The app already knows each
 * session's fees, top-ups and court cost; any gap becomes one visible "difference" line on
 * that session. Money that left the club (Uang Keluar) is added on its date, and an opening
 * balance is chosen so the balance on the anchor date equals the notes exactly.
 */

export interface WeekInApp {
  date: string;
  /** Fees collected − expenses (+ adjustments already there). */
  net: number;
  /** Deposit top-ups received that week: money in, counted by the notes. */
  topups: number;
}

export interface MoneyConfig {
  /** Per session date: how much the kas went up that week in the notes, and an optional label. */
  weeks: Record<string, { target: number; note?: string }>;
  /** Money that left the club, in rupiah. */
  outflows: { date: string; amount: number; note: string }[];
  /** A date and the kas the notes give for it, after that week. */
  anchor: { date: string; balance: number };
  /** Other kas figures from the notes, checked but not forced. */
  checkpoints?: { date: string; balance: number; note?: string }[];
}

export interface MoneyPlan {
  corrections: { date: string; amount: number; note: string }[];
  /** Weeks in the app with no target in the config: left as they are. */
  untargeted: string[];
  /** Targets for dates with no session in the app. */
  missing: string[];
  opening: number;
  checkpoints: { date: string; notes: number; app: number; note?: string }[];
}

export const DIFFERENCE_NOTE = 'Difference to the notes';

export function planMoneySync(weeks: WeekInApp[], config: MoneyConfig): MoneyPlan {
  const byDate = new Map(weeks.map((w) => [w.date, w]));
  const corrections: MoneyPlan['corrections'] = [];
  const untargeted: string[] = [];

  for (const w of weeks) {
    const t = config.weeks[w.date];
    if (!t) {
      untargeted.push(w.date);
      continue;
    }
    const diff = t.target - (w.net + w.topups);
    if (diff !== 0) corrections.push({ date: w.date, amount: diff, note: t.note ?? DIFFERENCE_NOTE });
  }
  const missing = Object.keys(config.weeks).filter((d) => !byDate.has(d));

  // Kas change per week once corrected, and the running balance before any opening amount.
  const change = (w: WeekInApp) => w.net + w.topups + (corrections.find((c) => c.date === w.date)?.amount ?? 0);
  const runningAt = (date: string) =>
    weeks.filter((w) => w.date <= date).reduce((sum, w) => sum + change(w), 0) -
    config.outflows.filter((o) => o.date <= date).reduce((sum, o) => sum + o.amount, 0);

  const opening = config.anchor.balance - runningAt(config.anchor.date);
  const checkpoints = (config.checkpoints ?? []).map((c) => ({
    date: c.date,
    notes: c.balance,
    app: opening + runningAt(c.date),
    note: c.note,
  }));

  return { corrections, untargeted, missing, opening, checkpoints };
}
