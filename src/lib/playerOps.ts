/**
 * Player changes from the player page: Member/Reclub, own price, merge two spellings, and "+1" guests.
 * A price only applies to new sessions: each attendance row keeps the amount it was charged.
 * One audit row per change; Undo registered. Rename lives in sessionOps (it is also on the session page).
 */
import type { Db } from './db.ts';
import { MAX_AMOUNT, parseRupiah } from './clubForm.ts';
import { formatDay, formatK } from './format.ts';
import { normalize } from '../match.ts';
import { OpError, registerUndo, type Actor, type OpResult } from './sessionOps.ts';
import type { PlayerType } from './guests.ts';

export { guestOf, newPlayerData, type PlayerType } from './guests.ts';

async function ownPlayer(db: Db, actor: Actor, id: string) {
  const player = await db.player.findFirst({ where: { id, clubId: actor.clubId } });
  if (!player) throw new OpError('That player isn’t part of this club.');
  return player;
}

async function prices(db: Db, clubId: string) {
  const club = await db.club.findUniqueOrThrow({ where: { id: clubId }, select: { memberPrice: true, reclubPrice: true } });
  return { MEMBER: club.memberPrice, RECLUB: club.reclubPrice };
}

/** The tag on the player page: "Member · 20k", "Reclub · 30k" or "Own price · 25k". */
export function priceTag(player: { type: PlayerType; priceOverride: number | null }, p: Record<PlayerType, number>): string {
  if (player.priceOverride !== null) return `Own price · ${formatK(player.priceOverride)}`;
  return `${player.type === 'MEMBER' ? 'Member' : 'Reclub'} · ${formatK(p[player.type])}`;
}

/** Member or Reclub. From the next session on. */
export async function setPlayerType(db: Db, actor: Actor, playerId: string, type: string): Promise<OpResult> {
  if (type !== 'MEMBER' && type !== 'RECLUB') throw new OpError('Pick Member or Reclub.');
  const player = await ownPlayer(db, actor, playerId);
  if (player.type === type) throw new OpError(`${player.name} is already ${type === 'MEMBER' ? 'a Member' : 'Reclub'}.`);
  const p = await prices(db, actor.clubId);
  const audit = await db.$transaction(async (tx) => {
    await tx.player.update({ where: { id: player.id }, data: { type } });
    return tx.auditLog.create({
      data: { clubId: actor.clubId, actorId: actor.userId, action: 'player.type', before: { playerId: player.id, name: player.name, type: player.type }, after: { playerId: player.id, name: player.name, type } },
    });
  });
  const own = player.priceOverride !== null ? ` (their own price ${formatK(player.priceOverride)} still applies)` : '';
  return { auditId: audit.id, summary: `${player.name} is now ${type === 'MEMBER' ? 'Member' : 'Reclub'} · ${formatK(p[type])}${own}` };
}

/** "25000", "25k" → 25000; empty → null (the normal price). */
export function parseOwnPrice(raw: string): { ok: true; price: number | null } | { ok: false; error: string } {
  if (!raw.trim()) return { ok: true, price: null };
  const price = parseRupiah(raw);
  if (price === null || price === 0) return { ok: false, error: 'Enter the price in rupiah, like 25000.' };
  if (price > MAX_AMOUNT) return { ok: false, error: 'That price looks too large.' };
  return { ok: true, price };
}

/** Their own price, or null for the normal Member/Reclub price again. From the next session on. */
export async function setOwnPrice(db: Db, actor: Actor, playerId: string, price: number | null): Promise<OpResult> {
  if (price !== null && (!Number.isInteger(price) || price <= 0 || price > MAX_AMOUNT)) throw new OpError('Enter the price in rupiah, like 25000.');
  const player = await ownPlayer(db, actor, playerId);
  if (player.priceOverride === price) throw new OpError('That’s already their price.');
  const p = await prices(db, actor.clubId);
  const audit = await db.$transaction(async (tx) => {
    await tx.player.update({ where: { id: player.id }, data: { priceOverride: price } });
    return tx.auditLog.create({
      data: {
        clubId: actor.clubId,
        actorId: actor.userId,
        action: 'player.price',
        before: { playerId: player.id, name: player.name, priceOverride: player.priceOverride },
        after: { playerId: player.id, name: player.name, priceOverride: price },
      },
    });
  });
  return {
    auditId: audit.id,
    summary: price === null ? `${player.name} pays the normal price again: ${formatK(p[player.type])}` : `${player.name}’s own price: ${formatK(price)}`,
  };
}

interface MergeBefore {
  player: { id: string; clubId: string; name: string; type: PlayerType; priceOverride: number | null; guestOfId: string | null; createdAt: string };
  aliases: string[];
  attendance: string[];
  brought: string[];
  adjustments: string[];
  guests: string[];
}

/**
 * Two spellings of the same person: everything of `otherId` moves to `keepId`, and the other
 * spelling (and its aliases) is kept as an alias so imports still match it. Undo splits them again.
 */
export async function mergePlayers(db: Db, actor: Actor, keepId: string, otherId: string): Promise<OpResult> {
  if (keepId === otherId) throw new OpError('Pick a different player.');
  const [keep, other] = await Promise.all([
    db.player.findFirst({ where: { id: keepId, clubId: actor.clubId }, include: { aliases: true } }),
    db.player.findFirst({ where: { id: otherId, clubId: actor.clubId }, include: { aliases: true } }),
  ]);
  if (!keep || !other) throw new OpError('That player isn’t part of this club.');

  // Both in the same session would leave one person counted twice there.
  const clash = await db.attendance.findMany({
    where: { playerId: keep.id, session: { attendance: { some: { playerId: other.id } } } },
    select: { session: { select: { date: true } } },
    orderBy: { session: { date: 'asc' } },
  });
  if (clash.length > 0) {
    const days = clash.map((c) => formatDay(c.session.date.toISOString())).join(', ');
    throw new OpError(`${keep.name} and ${other.name} both played on ${days}, so they look like two people. Nothing was merged.`);
  }

  const [attendance, brought, adjustments, guests] = await Promise.all([
    db.attendance.findMany({ where: { playerId: other.id }, select: { id: true } }),
    db.attendance.findMany({ where: { broughtById: other.id }, select: { id: true } }),
    db.adjustment.findMany({ where: { playerId: other.id }, select: { id: true } }),
    db.player.findMany({ where: { guestOfId: other.id }, select: { id: true } }),
  ]);
  const has = new Set([keep.name, ...keep.aliases.map((a) => a.alias)].map(normalize));
  const added = [...new Set([other.name, ...other.aliases.map((a) => a.alias)])].filter((a) => !has.has(normalize(a)));
  const before: MergeBefore = {
    player: { id: other.id, clubId: other.clubId, name: other.name, type: other.type, priceOverride: other.priceOverride, guestOfId: other.guestOfId, createdAt: other.createdAt.toISOString() },
    aliases: other.aliases.map((a) => a.alias),
    attendance: attendance.map((a) => a.id),
    brought: brought.map((a) => a.id),
    adjustments: adjustments.map((a) => a.id),
    guests: guests.map((g) => g.id).filter((id) => id !== keep.id),
  };

  const audit = await db.$transaction(async (tx) => {
    await tx.attendance.updateMany({ where: { playerId: other.id }, data: { playerId: keep.id } });
    await tx.attendance.updateMany({ where: { broughtById: other.id }, data: { broughtById: keep.id } });
    await tx.adjustment.updateMany({ where: { playerId: other.id }, data: { playerId: keep.id } });
    await tx.player.updateMany({ where: { id: { in: before.guests } }, data: { guestOfId: keep.id } });
    if (guests.some((g) => g.id === keep.id)) await tx.player.update({ where: { id: keep.id }, data: { guestOfId: null } });
    await tx.playerAlias.deleteMany({ where: { playerId: other.id } });
    await tx.playerAlias.createMany({ data: added.map((alias) => ({ playerId: keep.id, alias })), skipDuplicates: true });
    await tx.player.delete({ where: { id: other.id } });
    return tx.auditLog.create({
      data: { clubId: actor.clubId, actorId: actor.userId, action: 'player.merge', before: before as never, after: { kept: keep.id, name: keep.name, removed: other.name, aliases: added } },
    });
  });
  return { auditId: audit.id, summary: `Merged ${other.name} into ${keep.name}` };
}

registerUndo('player.type', async (tx, { before }) => {
  await tx.player.update({ where: { id: String(before.playerId) }, data: { type: before.type as PlayerType } });
});

registerUndo('player.price', async (tx, { before }) => {
  await tx.player.update({ where: { id: String(before.playerId) }, data: { priceOverride: (before.priceOverride as number | null) ?? null } });
});

registerUndo('player.merge', async (tx, { before, after }) => {
  const b = before as unknown as MergeBefore;
  const keepId = String(after.kept);
  await tx.player.create({ data: { ...b.player, createdAt: new Date(b.player.createdAt) } });
  await tx.playerAlias.deleteMany({ where: { playerId: keepId, alias: { in: (after.aliases as string[]) ?? [] } } });
  await tx.playerAlias.createMany({ data: b.aliases.map((alias) => ({ playerId: b.player.id, alias })), skipDuplicates: true });
  await tx.attendance.updateMany({ where: { id: { in: b.attendance } }, data: { playerId: b.player.id } });
  await tx.attendance.updateMany({ where: { id: { in: b.brought } }, data: { broughtById: b.player.id } });
  await tx.adjustment.updateMany({ where: { id: { in: b.adjustments } }, data: { playerId: b.player.id } });
  await tx.player.updateMany({ where: { id: { in: b.guests } }, data: { guestOfId: b.player.id } });
});
