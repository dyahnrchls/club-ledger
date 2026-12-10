'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../../../lib/db.ts';
import { attempt, currentActor, type ActionResult } from '../../../lib/actor.ts';
import { parseExpenseForm } from '../../../lib/expenseForm.ts';
import * as ops from '../../../lib/sessionOps.ts';
import { addChipIns, addOther, deleteOther, parseOtherForm, type OtherInput } from '../../../lib/otherOps.ts';
import { chipInRows, shortOfTarget, type ChipInChoice } from '../../../lib/target.ts';
import { summarizeSession } from '../../../money.ts';
import { toMoneySession } from '../../../lib/sort.ts';
import { isMoveTarget } from '../../../lib/sort.ts';

export type { ActionResult };

function done<T extends object>(sessionId: string, result: T): T {
  revalidatePath(`/sessions/${sessionId}`);
  revalidatePath('/');
  return result;
}

const run = <T extends object>(sessionId: string, work: (actor: Awaited<ReturnType<typeof currentActor>>) => Promise<T>) =>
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

/** "+ Deposit", "+ Chip in", "+ Other": counted once, as income of this session. */
export async function addOtherMoney(sessionId: string, input: OtherInput): Promise<ActionResult> {
  const parsed = parseOtherForm(input);
  if (!parsed.ok) return { error: parsed.error };
  return run(sessionId, (actor) => addOther(prisma, actor, sessionId, parsed.data));
}

export async function deleteOtherMoney(sessionId: string, id: string): Promise<ActionResult> {
  return run(sessionId, (actor) => deleteOther(prisma, actor, sessionId, String(id)));
}

/**
 * "Chip in to reach the target". The gap is worked out again here from what's saved, so two
 * organizers tapping at once can't both cover the same gap.
 */
export async function chipIn(sessionId: string, choice: ChipInChoice): Promise<ActionResult> {
  return run(sessionId, async (actor) => {
    const s = await prisma.session.findFirst({
      where: { id: sessionId, clubId: actor.clubId, deletedAt: null },
      include: { attendance: true, expenses: true, adjustments: true },
    });
    if (!s) throw new ops.OpError('This session was deleted or isn’t part of your club.');
    const net = summarizeSession(toMoneySession(s.id, '', s.attendance, s.expenses, null, s.adjustments)).net;
    const short = shortOfTarget(net, actor.club.weeklyTarget);
    if (choice.kind !== 'custom' && short === 0) throw new ops.OpError('The target is already reached.');
    const organizers = (await prisma.holder.findMany({ where: { clubId: actor.clubId, NOT: { name: 'Cash' } }, orderBy: { name: 'asc' } })).map((h) => h.id);
    return addChipIns(prisma, actor, sessionId, chipInRows(choice, short, organizers));
  });
}
