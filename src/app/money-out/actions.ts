'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../../lib/db.ts';
import { attempt, currentActor, type ActionResult } from '../../lib/actor.ts';
import { OpError } from '../../lib/sessionOps.ts';
import { addMoneyOut, deleteMoneyOut, editMoneyOut, parseMoneyOutForm, type MoneyOutInput } from '../../lib/moneyOut.ts';

function parsed(input: MoneyOutInput) {
  const r = parseMoneyOutForm(input);
  if (!r.ok) throw new OpError(r.error);
  return r.data;
}

const done = <T,>(result: T) => {
  revalidatePath('/', 'layout');
  return result;
};

export async function saveMoneyOut(id: string | null, input: MoneyOutInput): Promise<ActionResult> {
  return attempt(async () => {
    const actor = await currentActor();
    const data = parsed(input);
    const { auditId, summary } = id ? await editMoneyOut(prisma, actor, id, data) : await addMoneyOut(prisma, actor, data);
    return done({ auditId, summary });
  });
}

export async function removeMoneyOut(id: string): Promise<ActionResult> {
  return attempt(async () => done(await deleteMoneyOut(prisma, await currentActor(), id)));
}
