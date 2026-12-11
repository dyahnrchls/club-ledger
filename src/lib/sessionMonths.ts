/**
 * All sessions by month. The month list (count and net per month) is added up by the database;
 * a month's own sessions are loaded only when it is opened.
 * Net per session = paid to an account − expenses + other money, the same as summarizeSession().net.
 */
import type { Db } from './db.ts';

export interface SessionRow {
  id: string;
  /** "2026-11-28" */
  date: string;
  status: 'OPEN' | 'CLOSED';
  players: number;
  net: number;
}

export interface MonthTotal {
  /** "2026-11" */
  month: string;
  count: number;
  net: number;
}

const live = (clubId: string) => ({ clubId, deletedAt: null });

/** Net of each live session (all, a month, or the given ids), from three grouped sums. */
async function netsBySession(db: Db, clubId: string, only: { date?: { gte: Date; lt: Date }; ids?: string[] } = {}) {
  const session = { ...live(clubId), ...(only.date ? { date: only.date } : {}), ...(only.ids ? { id: { in: only.ids } } : {}) };
  const sum = { amount: true } as const;
  const [paid, expenses, other] = await Promise.all([
    db.attendance.groupBy({ by: ['sessionId'], where: { session, holderId: { not: null }, paidByDeposit: false }, _sum: sum }),
    db.expense.groupBy({ by: ['sessionId'], where: { session }, _sum: sum }),
    db.adjustment.groupBy({ by: ['sessionId'], where: { session }, _sum: sum }),
  ]);
  const net = new Map<string, number>();
  const add = (rows: { sessionId: string | null; _sum: { amount: number | null } }[], sign: number) => {
    for (const r of rows) if (r.sessionId) net.set(r.sessionId, (net.get(r.sessionId) ?? 0) + sign * (r._sum.amount ?? 0));
  };
  add(paid, 1);
  add(expenses, -1);
  add(other, 1);
  return net;
}

/** Every month with sessions, newest first. */
export async function sessionMonths(db: Db, clubId: string): Promise<MonthTotal[]> {
  const [sessions, net] = await Promise.all([
    db.session.findMany({ where: live(clubId), select: { id: true, date: true } }),
    netsBySession(db, clubId),
  ]);
  return groupByMonth(sessions.map((s) => ({ date: s.date.toISOString().slice(0, 10), net: net.get(s.id) ?? 0 })));
}

/** Pure part of sessionMonths. */
export function groupByMonth(sessions: { date: string; net: number }[]): MonthTotal[] {
  const months = new Map<string, MonthTotal>();
  for (const s of sessions) {
    const month = s.date.slice(0, 7);
    const m = months.get(month) ?? { month, count: 0, net: 0 };
    m.count++;
    m.net += s.net;
    months.set(month, m);
  }
  return [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
}

/** "2026-11" → that month's first day and the next month's first day. */
export function monthRange(month: string): { gte: Date; lt: Date } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) };
}

/** One month's sessions, newest first; or the latest `take` sessions when month is null. */
export async function sessionRows(db: Db, clubId: string, opts: { month: string } | { take: number }): Promise<SessionRow[]> {
  const date = 'month' in opts ? monthRange(opts.month) : undefined;
  const sessions = await db.session.findMany({
    where: { ...live(clubId), ...(date ? { date } : {}) },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    ...('take' in opts ? { take: opts.take } : {}),
    select: { id: true, date: true, status: true, _count: { select: { attendance: true } } },
  });
  if (sessions.length === 0) return [];
  // By id for the latest few: a date range on the date-only column can drop the newest day.
  const net = await netsBySession(db, clubId, date ? { date } : { ids: sessions.map((s) => s.id) });
  return sessions.map((s) => ({
    id: s.id,
    date: s.date.toISOString().slice(0, 10),
    status: s.status,
    players: s._count.attendance,
    net: net.get(s.id) ?? 0,
  }));
}

/** "2026-11" when it's a real month, else null (for ?open= in the URL). */
export function parseMonth(raw: string | undefined): string | null {
  if (!raw || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return null;
  return raw;
}
