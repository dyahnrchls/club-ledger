'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../lib/db.ts';
import { attempt, currentActor, type ActionResult } from '../lib/actor.ts';
import { undo } from '../lib/sessionOps.ts';
import '../lib/otherOps.ts'; // registers Undo for other money
import '../lib/moneyOut.ts'; // and for money out

/** The Undo bar's button. */
export async function undoChange(auditId: string): Promise<ActionResult & { sessionId?: string | null }> {
  return attempt(async () => {
    const actor = await currentActor();
    const result = await undo(prisma, actor, auditId);
    revalidatePath('/', 'layout');
    return result;
  });
}
