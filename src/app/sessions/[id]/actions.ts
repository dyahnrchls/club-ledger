'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '../../../auth.ts';
import { prisma } from '../../../lib/db.ts';
import { currentClub } from '../../../lib/club.ts';
import { parseExpenseForm } from '../../../lib/expenseForm.ts';
import { isMoveTarget, movePatch } from '../../../lib/sort.ts';

export interface ActionResult {
  error?: string;
}

/** Signed in, runs a club, and the session belongs to that club. */
async function ownedSession(sessionId: string) {
  const session = await auth();
  if (!session) throw new Error('Not signed in');
  const club = await currentClub(session.user.id);
  if (!club) throw new Error('No club');
  const s = await prisma.session.findFirst({
    where: { id: sessionId, clubId: club.id, deletedAt: null },
    select: { id: true },
  });
  if (!s) throw new Error('Session not found');
  return { userId: session.user.id, clubId: club.id, sessionId: s.id };
}

async function clubHolder(clubId: string, holderId: string) {
  return prisma.holder.findFirst({ where: { id: holderId, clubId }, select: { id: true, name: true } });
}

function done(sessionId: string): ActionResult {
  revalidatePath(`/sessions/${sessionId}`);
  revalidatePath('/');
  return {};
}

export async function moveEntries(sessionId: string, ids: string[], target: unknown): Promise<ActionResult> {
  const own = await ownedSession(sessionId);
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === 'string')) {
    return { error: 'Pick at least one player.' };
  }
  if (!isMoveTarget(target)) return { error: 'Unknown destination.' };
  if (target.kind === 'holder' && !(await clubHolder(own.clubId, target.holderId))) {
    return { error: 'That account isn’t part of this club.' };
  }

  const where = { sessionId: own.sessionId, id: { in: ids } };
  await prisma.$transaction([
    target.kind === 'paidNoShow'
      ? prisma.attendance.updateMany({
          where: { ...where, OR: [{ holderId: { not: null } }, { paidByDeposit: true }] },
          data: { noShow: true },
        })
      : prisma.attendance.updateMany({ where, data: movePatch(target) }),
    prisma.auditLog.create({
      data: { sessionId: own.sessionId, actorId: own.userId, action: 'attendance.move', after: { ids, target } },
    }),
  ]);
  return done(own.sessionId);
}

export async function addExpense(
  sessionId: string,
  input: { category?: string; amount?: string; holderId?: string },
): Promise<ActionResult> {
  const own = await ownedSession(sessionId);
  const result = parseExpenseForm(input);
  if (!result.ok) return { error: result.error };
  if (!(await clubHolder(own.clubId, result.data.holderId))) return { error: 'That account isn’t part of this club.' };

  await prisma.$transaction([
    prisma.expense.create({ data: { sessionId: own.sessionId, ...result.data } }),
    prisma.auditLog.create({
      data: { sessionId: own.sessionId, actorId: own.userId, action: 'expense.add', after: { ...result.data } },
    }),
  ]);
  return done(own.sessionId);
}

export async function deleteExpense(sessionId: string, expenseId: string): Promise<ActionResult> {
  const own = await ownedSession(sessionId);
  const expense = await prisma.expense.findFirst({ where: { id: expenseId, sessionId: own.sessionId } });
  if (!expense) return { error: 'That expense was already removed.' };

  await prisma.$transaction([
    prisma.expense.delete({ where: { id: expense.id } }),
    prisma.auditLog.create({
      data: {
        sessionId: own.sessionId,
        actorId: own.userId,
        action: 'expense.delete',
        before: { category: expense.category, amount: expense.amount, holderId: expense.holderId },
      },
    }),
  ]);
  return done(own.sessionId);
}

export async function setSessionStatus(sessionId: string, status: 'OPEN' | 'CLOSED'): Promise<ActionResult> {
  const own = await ownedSession(sessionId);
  if (status !== 'OPEN' && status !== 'CLOSED') return { error: 'Unknown status.' };
  await prisma.$transaction([
    prisma.session.update({ where: { id: own.sessionId }, data: { status } }),
    prisma.auditLog.create({
      data: { sessionId: own.sessionId, actorId: own.userId, action: status === 'CLOSED' ? 'session.close' : 'session.reopen' },
    }),
  ]);
  return done(own.sessionId);
}
