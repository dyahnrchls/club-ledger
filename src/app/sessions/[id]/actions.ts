'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../../../lib/db.ts';
import { attempt, currentActor, type ActionResult } from '../../../lib/actor.ts';
import { MAX_AMOUNT, parseRupiah } from '../../../lib/clubForm.ts';
import { parseExpenseForm } from '../../../lib/expenseForm.ts';
import * as ops from '../../../lib/sessionOps.ts';
import { isMoveTarget } from '../../../lib/sort.ts';

export type { ActionResult };

function done<T extends object>(sessionId: string, result: T): T {
  revalidatePath(`/sessions/${sessionId}`);
  revalidatePath('/');
  return result;
}

const run = <T extends object>(sessionId: string, work: (actor: ops.Actor) => Promise<T>) =>
  attempt(async () => done(sessionId, await work(await currentActor())));

export async function moveEntries(sessionId: string, ids: string[], target: unknown): Promise<ActionResult> {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return { error: 'Pick at least one player.' };
  if (!isMoveTarget(target)) return { error: 'Unknown destination.' };
  return run(sessionId, (actor) => ops.moveEntries(prisma, actor, sessionId, ids, target));
}

export async function addPlayer(sessionId: string, input: { playerId?: string; name?: string }): Promise<ActionResult> {
  return run(sessionId, (actor) => ops.addPlayer(prisma, actor, sessionId, { playerId: input.playerId, name: input.name }));
}

export async function removeEntries(sessionId: string, ids: string[]): Promise<ActionResult> {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) return { error: 'Pick at least one player.' };
  return run(sessionId, (actor) => ops.removeEntries(prisma, actor, sessionId, ids));
}

export async function renamePlayer(sessionId: string, playerId: string, name: string): Promise<ActionResult> {
  return run(sessionId, (actor) => ops.renamePlayer(prisma, actor, String(playerId), String(name ?? ''), sessionId));
}

export async function pasteAgain(sessionId: string, text: string): Promise<ActionResult> {
  return run(sessionId, (actor) => ops.repaste(prisma, actor, sessionId, String(text ?? '')));
}

export async function deleteSession(sessionId: string): Promise<ActionResult> {
  return run(sessionId, (actor) => ops.deleteSession(prisma, actor, sessionId));
}

export async function restoreSession(sessionId: string): Promise<ActionResult> {
  return run(sessionId, (actor) => ops.restoreSession(prisma, actor, sessionId));
}

export async function setSessionStatus(sessionId: string, status: 'OPEN' | 'CLOSED'): Promise<ActionResult> {
  if (status !== 'OPEN' && status !== 'CLOSED') return { error: 'Unknown status.' };
  return run(sessionId, (actor) => ops.setStatus(prisma, actor, sessionId, status));
}

export async function addExpense(sessionId: string, input: { category?: string; amount?: string }): Promise<ActionResult> {
  const result = parseExpenseForm(input);
  if (!result.ok) return { error: result.error };
  return run(sessionId, (actor) => ops.addExpense(prisma, actor, sessionId, result.data));
}

export async function deleteExpense(sessionId: string, expenseId: string): Promise<ActionResult> {
  return run(sessionId, (actor) => ops.deleteExpense(prisma, actor, sessionId, String(expenseId)));
}

/** Old-style deposit top-up; replaced by Other money in the next step. */
export async function addTopup(sessionId: string, input: { playerId?: string; amount?: string; holderId?: string }): Promise<ActionResult> {
  const amount = parseRupiah(input.amount ?? '');
  if (amount === null || amount === 0) return { error: 'Enter the top-up amount, like 90000.' };
  if (amount > MAX_AMOUNT) return { error: 'That amount looks too large.' };
  return run(sessionId, async (actor) => {
    const holder = await prisma.holder.findFirst({ where: { id: input.holderId ?? '', clubId: actor.clubId } });
    if (!holder) throw new ops.OpError('Pick who received the money.');
    const player = await prisma.player.findFirst({ where: { id: input.playerId ?? '', clubId: actor.clubId }, select: { id: true } });
    if (!player) throw new ops.OpError('That player isn’t part of this club.');
    const data = { playerId: player.id, holderId: holder.id, amount, sessionId };
    await prisma.$transaction([
      prisma.depositTopup.create({ data }),
      prisma.auditLog.create({ data: { clubId: actor.clubId, sessionId, actorId: actor.userId, action: 'deposit.topup', after: data } }),
    ]);
    return {};
  });
}

export async function deleteTopup(sessionId: string, topupId: string): Promise<ActionResult> {
  return run(sessionId, async (actor) => {
    const topup = await prisma.depositTopup.findFirst({ where: { id: topupId, sessionId, player: { clubId: actor.clubId } } });
    if (!topup) throw new ops.OpError('That top-up was already removed.');
    await prisma.$transaction([
      prisma.depositTopup.delete({ where: { id: topup.id } }),
      prisma.auditLog.create({
        data: { clubId: actor.clubId, sessionId, actorId: actor.userId, action: 'deposit.topup.delete', before: { playerId: topup.playerId, amount: topup.amount } },
      }),
    ]);
    return {};
  });
}
