import { prisma, type Db } from './db.ts';
import { toMoneySession } from './sort.ts';
import { CLUB, balanceFromTotals, depositsFromTotals, type ClubBalance, type LedgerEvent } from '../money.ts';

/**
 * Every money event of a club, in the shape src/money.ts calculates from.
 * Loads everything: the pages use the sums below instead. Kept as the reference they are tested against.
 */
export async function clubLedger(clubId: string, db: Db = prisma): Promise<LedgerEvent[]> {
  const [sessions, topups, transfers, outflows, adjustments, corrections] = await Promise.all([
    db.session.findMany({
      where: { clubId, deletedAt: null },
      select: {
        id: true,
        date: true,
        attendance: { select: { playerId: true, amount: true, holderId: true, paidByDeposit: true, noShow: true } },
        expenses: { select: { category: true, amount: true, holderId: true } },
        adjustments: { select: { amount: true, note: true, holderId: true } },
      },
    }),
    db.depositTopup.findMany({ where: { player: { clubId } } }),
    db.transfer.findMany({ where: { from: { clubId } } }),
    db.outflow.findMany({ where: { holder: { clubId } } }),
    db.adjustment.findMany({ where: { holder: { clubId }, sessionId: null } }),
    db.depositCorrection.findMany({ where: { player: { clubId } } }),
  ]);

  return [
    ...sessions.map((s): LedgerEvent => ({
      kind: 'SESSION',
      session: toMoneySession(s.id, s.date.toISOString().slice(0, 10), s.attendance, s.expenses, null, s.adjustments),
    })),
    ...topups.map((t): LedgerEvent => ({ kind: 'DEPOSIT_TOPUP', playerId: t.playerId, amount: t.amount, paidTo: t.holderId })),
    ...transfers.map((t): LedgerEvent => ({ kind: 'TRANSFER', from: t.fromId, to: t.toId, amount: t.amount })),
    ...outflows.map((o): LedgerEvent => ({ kind: 'OUTFLOW', from: o.holderId, amount: o.amount, note: o.note })),
    ...adjustments.map((a): LedgerEvent => ({ kind: 'ADJUSTMENT', holder: a.holderId, amount: a.amount, note: a.note })),
    ...corrections.map((c): LedgerEvent => ({ kind: 'DEPOSIT_CORRECTION', playerId: c.playerId, amount: c.amount, note: c.note })),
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
  const [collected, expenses, adjustments, topups, transfersOut, transfersIn, outflows] = await Promise.all([
    db.attendance.groupBy({ by: ['holderId'], where: { session, holderId: { not: null }, paidByDeposit: false }, _sum: sum }),
    db.expense.groupBy({ by: ['holderId'], where: { session }, _sum: sum }),
    db.adjustment.groupBy({ by: ['holderId'], where: { OR: [{ session }, { sessionId: null, holder: { clubId } }] }, _sum: sum }),
    db.depositTopup.groupBy({ by: ['holderId'], where: { player: { clubId } }, _sum: sum }),
    db.transfer.groupBy({ by: ['fromId'], where: { from: { clubId } }, _sum: sum }),
    db.transfer.groupBy({ by: ['toId'], where: { from: { clubId } }, _sum: sum }),
    db.outflow.groupBy({ by: ['holderId'], where: { holder: { clubId } }, _sum: sum }),
  ]);
  return balanceFromTotals({
    collected: sums(collected, 'holderId'),
    expenses: sums(expenses, 'holderId'),
    adjustments: sums(adjustments, 'holderId'),
    topups: sums(topups, 'holderId'),
    transfersOut: sums(transfersOut, 'fromId'),
    transfersIn: sums(transfersIn, 'toId'),
    outflows: sums(outflows, 'holderId'),
  });
}

/** depositBalances(clubLedger(clubId)), added up by the database. */
export async function depositBalancesSql(clubId: string, db: Db = prisma): Promise<Record<string, number>> {
  const [topups, used, corrections] = await Promise.all([
    db.depositTopup.groupBy({ by: ['playerId'], where: { player: { clubId } }, _sum: { amount: true } }),
    db.attendance.groupBy({ by: ['playerId'], where: { session: liveSession(clubId), paidByDeposit: true }, _sum: { amount: true } }),
    db.depositCorrection.groupBy({ by: ['playerId'], where: { player: { clubId } }, _sum: { amount: true } }),
  ]);
  return depositsFromTotals(sums(topups, 'playerId'), sums(used, 'playerId'), sums(corrections, 'playerId'));
}
