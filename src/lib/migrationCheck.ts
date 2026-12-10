/**
 * Proves the simple-deposits migration (prisma/migrations/20261211100000_other_money) keeps the
 * money the same: every session's total and the club balance, before vs after.
 *
 * Before, a deposit top-up was money of its own and deposit-paid fees were left out. After, the
 * top-up is other money in its session and deposit-paid rows are 0. So per session:
 *   before: fees + top-ups paid at it − expenses + other money
 *   after:  fees − expenses + other money (deposits included)
 * and these must be equal, as must the club balance. Plain SQL, so it runs on either schema.
 * Used by scripts/check-other-money.ts (on a copy of the real data) and test/migrationCheck.test.ts.
 */
import { formatDay, formatRupiah } from './format.ts';

export type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export interface MoneySnapshot {
  /** Per club: session id → { date, total }, and the club balance. */
  clubs: Record<string, { sessions: Record<string, { date: string; total: number }>; balance: number }>;
}

const n = (v: unknown) => Number(v ?? 0);

async function snapshot(q: Query, withTopups: boolean): Promise<MoneySnapshot> {
  const topups = withTopups
    ? `+ COALESCE((SELECT SUM(t."amount") FROM "DepositTopup" t WHERE t."sessionId" = s."id"), 0)`
    : '';
  const sessions = await q(`
    SELECT s."id", s."clubId", to_char(s."date", 'YYYY-MM-DD') AS "date",
      COALESCE((SELECT SUM(a."amount") FROM "Attendance" a WHERE a."sessionId" = s."id" AND a."holderId" IS NOT NULL AND a."paidByDeposit" = false), 0)
      - COALESCE((SELECT SUM(x."amount") FROM "Expense" x WHERE x."sessionId" = s."id"), 0)
      + COALESCE((SELECT SUM(j."amount") FROM "Adjustment" j WHERE j."sessionId" = s."id"), 0)
      ${topups} AS "total"
    FROM "Session" s WHERE s."deletedAt" IS NULL`);

  // Money not tied to a live session: other money with no session, top-ups with none (before), minus money out.
  const loose = await q(`
    SELECT h."clubId",
      COALESCE((SELECT SUM(j."amount") FROM "Adjustment" j JOIN "Holder" hj ON hj."id" = j."holderId" WHERE j."sessionId" IS NULL AND hj."clubId" = h."clubId"), 0)
      ${withTopups ? `+ COALESCE((SELECT SUM(t."amount") FROM "DepositTopup" t JOIN "Holder" ht ON ht."id" = t."holderId" WHERE t."sessionId" IS NULL AND ht."clubId" = h."clubId"), 0)` : ''}
      - COALESCE((SELECT SUM(o."amount") FROM "Outflow" o ${
        // Before the money-out migration an outflow only knew its holder.
        withTopups ? `JOIN "Holder" ho ON ho."id" = o."holderId" WHERE ho."clubId" = h."clubId"` : `WHERE o."clubId" = h."clubId"`
      }), 0) AS "total"
    FROM (SELECT DISTINCT "clubId" FROM "Holder") h`);

  const clubs: MoneySnapshot['clubs'] = {};
  const club = (id: string) => (clubs[id] ??= { sessions: {}, balance: 0 });
  for (const s of sessions) {
    const c = club(String(s.clubId));
    c.sessions[String(s.id)] = { date: String(s.date), total: n(s.total) };
    c.balance += n(s.total);
  }
  for (const l of loose) club(String(l.clubId)).balance += n(l.total);
  return { clubs };
}

/** On the schema before the migration (DepositTopup still there). */
export const snapshotBefore = (q: Query) => snapshot(q, true);
/** On the schema after it. */
export const snapshotAfter = (q: Query) => snapshot(q, false);

export interface Comparison {
  ok: boolean;
  /** One line per session and per club balance, oldest first; differences marked "✗". */
  lines: string[];
  differences: number;
}

export function compareSnapshots(before: MoneySnapshot, after: MoneySnapshot): Comparison {
  const lines: string[] = [];
  let differences = 0;
  const clubIds = [...new Set([...Object.keys(before.clubs), ...Object.keys(after.clubs)])].sort();
  for (const id of clubIds) {
    const b = before.clubs[id] ?? { sessions: {}, balance: 0 };
    const a = after.clubs[id] ?? { sessions: {}, balance: 0 };
    const sessionIds = [...new Set([...Object.keys(b.sessions), ...Object.keys(a.sessions)])].sort((x, y) =>
      (b.sessions[x]?.date ?? a.sessions[x]?.date ?? '').localeCompare(b.sessions[y]?.date ?? a.sessions[y]?.date ?? ''),
    );
    for (const s of sessionIds) {
      const was = b.sessions[s];
      const now = a.sessions[s];
      const same = was !== undefined && now !== undefined && was.total === now.total;
      if (!same) differences++;
      const date = (was ?? now)!.date;
      lines.push(`${same ? '✓' : '✗'} ${formatDay(date)} ${date.slice(0, 4)}  ${was ? formatRupiah(was.total) : 'missing'} → ${now ? formatRupiah(now.total) : 'missing'}`);
    }
    const same = b.balance === a.balance;
    if (!same) differences++;
    lines.push(`${same ? '✓' : '✗'} Club balance  ${formatRupiah(b.balance)} → ${formatRupiah(a.balance)}`);
  }
  return { ok: differences === 0, lines, differences };
}
