'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '../../lib/db.ts';
import { attempt, currentActor, type ActionResult } from '../../lib/actor.ts';
import { OpError, renamePlayer } from '../../lib/sessionOps.ts';
import { mergePlayers, parseOwnPrice, setOwnPrice, setPlayerType } from '../../lib/playerOps.ts';

export type { ActionResult };

function run(work: (actor: Awaited<ReturnType<typeof currentActor>>) => Promise<ActionResult>): Promise<ActionResult> {
  return attempt(async () => {
    const result = await work(await currentActor());
    revalidatePath('/', 'layout');
    return result;
  });
}

/** The tag on the player page: Member · 20k or Reclub · 30k. */
export async function changePlayerType(playerId: string, type: string) {
  return run((actor) => setPlayerType(prisma, actor, playerId, type));
}

/** Their own price; an empty field means the normal price again. */
export async function changeOwnPrice(playerId: string, raw: string) {
  return run((actor) => {
    const parsed = parseOwnPrice(raw);
    if (!parsed.ok) throw new OpError(parsed.error);
    return setOwnPrice(prisma, actor, playerId, parsed.price);
  });
}

export async function renameFromPlayerPage(playerId: string, name: string) {
  return run((actor) => renamePlayer(prisma, actor, playerId, name));
}

/** `otherId` goes into `keepId`; its name stays as an alias. */
export async function mergeInto(keepId: string, otherId: string) {
  return run((actor) => mergePlayers(prisma, actor, keepId, otherId));
}
