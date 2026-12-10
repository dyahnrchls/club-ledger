import { prisma, type Db } from './db.ts';

export interface PlayerCount {
  id: string;
  name: string;
  type: 'MEMBER' | 'RECLUB';
  priceOverride: number | null;
  /** Set for a "+1" guest: the player who brought them. */
  guestOfId: string | null;
  /** Live sessions they came to (a paid no-show doesn't count), as in playerStats(). */
  sessions: number;
  firstSeen: string | null;
  lastSeen: string | null;
}

const isoDay = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

/** How often each player came, counted by the database. */
export async function attendanceCounts(clubId: string, db: Db = prisma) {
  const rows = await db.$queryRaw<{ playerId: string; sessions: number; first: Date; last: Date }[]>`
    SELECT a."playerId", COUNT(*)::int AS sessions, MIN(s."date") AS first, MAX(s."date") AS last
    FROM "Attendance" a
    JOIN "Session" s ON s."id" = a."sessionId"
    WHERE s."clubId" = ${clubId} AND s."deletedAt" IS NULL AND a."noShow" = false
    GROUP BY a."playerId"`;
  return new Map(rows.map((r) => [r.playerId, { sessions: Number(r.sessions), firstSeen: isoDay(r.first), lastSeen: isoDay(r.last) }]));
}

/**
 * Every player of the club with how often they came, most sessions first.
 * "+1" guests aren't players of their own: they're left out unless `guests` is set.
 */
export async function clubPlayerCounts(clubId: string, db: Db = prisma, { guests = false } = {}): Promise<PlayerCount[]> {
  const [players, counts] = await Promise.all([
    db.player.findMany({ where: { clubId, ...(guests ? {} : { guestOfId: null }) }, select: { id: true, name: true, type: true, priceOverride: true, guestOfId: true } }),
    attendanceCounts(clubId, db),
  ]);
  const list = players.map((p) => ({ ...p, ...(counts.get(p.id) ?? { sessions: 0, firstSeen: null, lastSeen: null }) }));
  list.sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
  return list;
}

const TRANSFER_SUFFIX = ' · transfer';

/** Lowercase names of the club's organizers, taken from their "<name> · transfer" accounts. */
export async function organizerNames(clubId: string): Promise<Set<string>> {
  const holders = await prisma.holder.findMany({
    where: { clubId, name: { endsWith: TRANSFER_SUFFIX } },
    select: { name: true },
  });
  return new Set(holders.map((h) => h.name.slice(0, -TRANSFER_SUFFIX.length).trim().toLowerCase()));
}
