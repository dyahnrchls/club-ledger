import { prisma, type Db } from './db.ts';
import { toMoneySession } from './sort.ts';
import { CLUB, balanceFromTotals, type ClubBalance, type LedgerEvent } from '../money.ts';
import type { DepositPaid } from './deposit.ts';

/**
 * Every money event of a club, in the shape src/money.ts calculates from.
 * Loads everything: the pages use the sums below instead. Kept as the reference they are tested against.
 */
export async function clubLedger(clubId: string, db: Db = prisma): Promise<LedgerEvent[]> {
  const [sessions, transfers, outflows, adjustments] = await Promise.all([
    db.session.findMany({
      where: { clubId, deletedAt: null },
      select: {
        id: true,
        date: true,
        attendance: { select: { playerId: true, amount: true, holderId: true, paidByDeposit: true, noShow: true } },
        expenses: { select: { category: true, amount: true, holderId: true } },
        adjustments: { select: { amount: true, note: true, holderId: true, kind: true } },
      },
    }),
    db.transfer.findMany({ where: { from: { clubId } } }),
    db.outflow.findMany({ where: { holder: { clubId } } }),
    db.adjustment.findMany({ where: { holder: { clubId }, sessionId: null } }),
  ]);

  return [
    ...sessions.map((s): LedgerEvent => ({
      kind: 'SESSION',
      session: toMoneySession(s.id, s.date.toISOString().slice(0, 10), s.attendance, s.expenses, null, s.adjustments),
    })),
    ...transfers.map((t): LedgerEvent => ({ kind: 'TRANSFER', from: t.fromId, to: t.toId, amount: t.amount })),
    ...outflows.map((o): LedgerEvent => ({ kind: 'OUTFLOW', from: o.holderId, amount: o.amount, note: o.note })),
    ...adjustments.map((a): LedgerEvent => ({ kind: 'ADJUSTMENT', holder: a.holderId, amount: a.amount, note: a.note })),
  ];
}

/** groupBy rows → { key: sum }. Rows with no account belong to the club balance itself (CLUB). */
function sums<K extends string>(rows: ({ _sum: { amount: number | null } } & Record<K, string | null>)[], key: K) {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = r[key] ?? CLUB;
    out[k] = (out[k] ?? 0) + (r._sum.amount ?? 0);
  }
  return out;
}

const liveSession = (clubId: string) => ({ clubId, deletedAt: null });

/** clubBalance(clubLedger(clubId)), added up by the database. */
export async function clubBalanceSql(clubId: string, db: Db = prisma): Promise<ClubBalance> {
  const session = liveSession(clubId);
  const sum = { amount: true } as const;
  const [collected, expenses, adjustments, transfersOut, transfersIn, outflows] = await Promise.all([
    db.attendance.groupBy({ by: ['holderId'], where: { session, holderId: { not: null }, paidByDeposit: false }, _sum: sum }),
    db.expense.groupBy({ by: ['holderId'], where: { session }, _sum: sum }),
    db.adjustment.groupBy({ by: ['holderId'], where: { OR: [{ session }, { sessionId: null, holder: { clubId } }] }, _sum: sum }),
    db.transfer.groupBy({ by: ['fromId'], where: { from: { clubId } }, _sum: sum }),
    db.transfer.groupBy({ by: ['toId'], where: { from: { clubId } }, _sum: sum }),
    db.outflow.groupBy({ by: ['holderId'], where: { holder: { clubId } }, _sum: sum }),
  ]);
  return balanceFromTotals({
    collected: sums(collected, 'holderId'),
    expenses: sums(expenses, 'holderId'),
    adjustments: sums(adjustments, 'holderId'),
    transfersOut: sums(transfersOut, 'fromId'),
    transfersIn: sums(transfersIn, 'toId'),
    outflows: sums(outflows, 'holderId'),
  });
}

/** Per player: deposits paid (in live sessions) and the dates of sessions paid by deposit. */
export async function depositsByPlayer(clubId: string, db: Db = prisma, playerId?: string) {
  const [paid, used] = await Promise.all([
    db.adjustment.findMany({
      where: { kind: 'DEPOSIT', playerId: playerId ?? { not: null }, player: { clubId }, OR: [{ sessionId: null }, { session: { deletedAt: null } }] },
      select: { playerId: true, amount: true, weeks: true, at: true, holderId: true, session: { select: { date: true } } },
    }),
    db.attendance.findMany({
      where: { paidByDeposit: true, session: liveSession(clubId), ...(playerId ? { playerId } : {}) },
      select: { playerId: true, sessionId: true, noShow: true, session: { select: { date: true } } },
    }),
  ]);
  const deposits = new Map<string, (DepositPaid & { holderId: string })[]>();
  for (const d of paid) {
    const list = deposits.get(d.playerId!) ?? [];
    list.push({ amount: d.amount, weeks: d.weeks, date: (d.session?.date ?? d.at).toISOString().slice(0, 10), holderId: d.holderId });
    deposits.set(d.playerId!, list);
  }
  const usedDates = new Map<string, string[]>();
  for (const u of used) usedDates.set(u.playerId, [...(usedDates.get(u.playerId) ?? []), u.session.date.toISOString().slice(0, 10)]);
  return { deposits, usedDates, uses: used.map((u) => ({ playerId: u.playerId, sessionId: u.sessionId, noShow: u.noShow, date: u.session.date.toISOString().slice(0, 10) })) };
}
