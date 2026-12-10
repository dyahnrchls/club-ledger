'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { auth } from '../../auth.ts';
import { prisma } from '../../lib/db.ts';
import { currentClub } from '../../lib/club.ts';
import { MAX_AMOUNT, parseRupiah } from '../../lib/clubForm.ts';
import { formatDay } from '../../lib/format.ts';

export interface PlayerActionResult {
  error?: string;
}

async function own() {
  const session = await auth();
  if (!session) throw new Error('Not signed in');
  const club = await currentClub(session.user.id);
  if (!club) throw new Error('No club');
  return { userId: session.user.id, clubId: club.id };
}

/** Member or Reclub, and an optional fixed price. Past sessions keep the price they were played at. */
export async function setPlayerPrice(
  playerId: string,
  input: { type?: string; price?: string },
): Promise<PlayerActionResult> {
  const { userId, clubId } = await own();
  const player = await prisma.player.findFirst({ where: { id: playerId, clubId } });
  if (!player) return { error: 'Player not found.' };
  if (input.type !== 'MEMBER' && input.type !== 'RECLUB') return { error: 'Pick Member or Reclub.' };

  let priceOverride: number | null = null;
  if (input.price?.trim()) {
    priceOverride = parseRupiah(input.price);
    if (priceOverride === null) return { error: 'Enter the price in rupiah, like 25000, or leave it empty.' };
    if (priceOverride > MAX_AMOUNT) return { error: 'That price looks too large.' };
  }

  await prisma.$transaction([
    prisma.player.update({ where: { id: player.id }, data: { type: input.type, priceOverride } }),
    prisma.auditLog.create({
      data: {
        clubId,
        actorId: userId,
        action: 'player.price',
        before: { playerId: player.id, type: player.type, priceOverride: player.priceOverride },
        after: { playerId: player.id, type: input.type, priceOverride },
      },
    }),
  ]);
  revalidatePath(`/players/${player.id}`);
  revalidatePath('/players');
  return {};
}

/**
 * Two spellings of the same person: everything of `otherId` moves to `keepId`,
 * the other spelling is kept as an alias (so imports match it), then `otherId` is removed.
 */
export async function mergePlayers(keepId: string, otherId: string): Promise<PlayerActionResult> {
  const { userId, clubId } = await own();
  if (keepId === otherId) return { error: 'Pick a different player.' };
  const [keep, other] = await Promise.all([
    prisma.player.findFirst({ where: { id: keepId, clubId }, include: { aliases: true } }),
    prisma.player.findFirst({ where: { id: otherId, clubId }, include: { aliases: true } }),
  ]);
  if (!keep || !other) return { error: 'Player not found.' };

  // Both in the same session would leave one person counted twice there: ask to fix that session first.
  const clash = await prisma.attendance.findMany({
    where: { playerId: keep.id, session: { attendance: { some: { playerId: other.id } } } },
    select: { session: { select: { date: true } } },
  });
  if (clash.length > 0) {
    const days = clash.map((c) => formatDay(c.session.date.toISOString())).join(', ');
    return { error: `${keep.name} and ${other.name} both played on ${days}, so they look like two people. Nothing was merged.` };
  }

  const aliases = [other.name, ...other.aliases.map((a) => a.alias)]
    .filter((a) => a.toLowerCase() !== keep.name.toLowerCase())
    .map((alias) => ({ playerId: keep.id, alias }));

  await prisma.$transaction([
    prisma.attendance.updateMany({ where: { playerId: other.id }, data: { playerId: keep.id } }),
    prisma.attendance.updateMany({ where: { broughtById: other.id }, data: { broughtById: keep.id } }),
    prisma.adjustment.updateMany({ where: { playerId: other.id }, data: { playerId: keep.id } }),
    prisma.playerAlias.deleteMany({ where: { playerId: other.id } }),
    prisma.playerAlias.createMany({ data: aliases, skipDuplicates: true }),
    prisma.player.delete({ where: { id: other.id } }),
    prisma.auditLog.create({
      data: { clubId, actorId: userId, action: 'player.merge', before: { removed: other.id, name: other.name }, after: { kept: keep.id, name: keep.name } },
    }),
  ]);
  revalidatePath('/players');
  revalidatePath('/');
  redirect(`/players/${keep.id}`);
}
