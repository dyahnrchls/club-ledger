/**
 * "+1" guests: "Aufa +1" is someone Aufa brought along, attached to Aufa instead of being a player
 * of their own. Separate from playerOps so sessionOps and the import can use it without a cycle.
 */
import type { Db } from './db.ts';
import { normalize } from '../match.ts';

export type PlayerType = 'MEMBER' | 'RECLUB';

/** "Aufa +2" → { host: "Aufa", count: 2 }; a normal name → null. */
export function guestOf(name: string): { host: string; count: number } | null {
  const m = /^(.*\S)\s*\+\s*(\d+)\s*$/.exec(name.trim());
  if (!m) return null;
  const count = Number(m[2]);
  return count > 0 ? { host: m[1]!.trim(), count } : null;
}

/**
 * What a new player is saved with. "Aufa +1" is attached to Aufa when Aufa is a player of the club,
 * so the guest isn't counted as a player of their own.
 */
export async function newPlayerData(db: Pick<Db, 'player'>, clubId: string, name: string, type: PlayerType = 'RECLUB') {
  const guest = guestOf(name);
  let guestOfId: string | null = null;
  if (guest) {
    const hosts = await db.player.findMany({ where: { clubId, guestOfId: null }, select: { id: true, name: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    guestOfId = hosts.find((h) => normalize(h.name) === normalize(guest.host))?.id ?? null;
  }
  return { clubId, name, type, guestOfId };
}
