import { prisma } from './db.ts';
import { toMoneySession } from './sort.ts';
import { clubBalance, depositBalances, summarizeSession, type LedgerEvent } from '../money.ts';

/** Every money event of a club, in the shape src/money.ts calculates from. */
export async function clubLedger(clubId: string): Promise<LedgerEvent[]> {
  const [sessions, topups, transfers, outflows, adjustments] = await Promise.all([
    prisma.session.findMany({
      where: { clubId, deletedAt: null },
      select: {
        id: true,
        date: true,
        attendance: { select: { playerId: true, amount: true, holderId: true, paidByDeposit: true, noShow: true } },
        expenses: { select: { category: true, amount: true, holderId: true } },
        adjustments: { select: { amount: true, note: true, holderId: true } },
      },
    }),
    prisma.depositTopup.findMany({ where: { player: { clubId } } }),
    prisma.transfer.findMany({ where: { from: { clubId } } }),
    prisma.outflow.findMany({ where: { holder: { clubId } } }),
    prisma.adjustment.findMany({ where: { holder: { clubId }, sessionId: null } }),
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
  ];
}

export async function clubSummary(clubId: string) {
  const events = await clubLedger(clubId);
  const netBySession = new Map<string, number>();
  for (const ev of events) if (ev.kind === 'SESSION') netBySession.set(ev.session.id, summarizeSession(ev.session).net);
  return { balance: clubBalance(events), netBySession, deposits: depositBalances(events) };
}
